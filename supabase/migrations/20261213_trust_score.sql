-- Migration: Trust score, tier, completions, completion rate and response
-- time are calculated (they were never updated: everyone was 0 / Member).
-- See docs/TRUST_SCORE.md for the formula in plain words.
--
-- Score 0–100:
--   Jobs completed   ≤35  35·(1 − 0.85^jobs). Jobs = shout-outs you helped
--                         complete, plus your FIRST completed shout-out as a
--                         poster (counts once; later ones add nothing).
--   Review rating    ≤30  Reviews you got as the helper. Average pulled toward
--                         4★ by 3 imaginary reviews, scaled by n/(n+2), so a
--                         single review can't swing it.
--   Reliability      ≤20  Completed ÷ (completed + accepted-but-abandoned for
--                         30+ days). 10 until you've 2 such jobs.
--   Responsiveness   ≤10  Median hours from shout-out to your accepting it:
--                         <2h 10, <12h 7, <48h 4, else 0. 5 with no history.
--   Tenure & circle   ≤5  1 per month on MyKonnect (max 3), +2 with 5+ in circle.
--   Penalties             −10 per moderation violation; suspended = 0.
--
-- Tiers: Trusted  = 70+, 10+ helped jobs, 4.5★+ average (as helper)
--        Connector = 40+, 3+ helped jobs
--        Member    = everyone else
--        Founding  = set by MyKonnect; never changed here.
-- Recalculated on every completion, acceptance, review and circle change,
-- and nightly (time-based parts).

-- ─── The formula (pure, so it can be tested on its own) ──────────────────────

CREATE OR REPLACE FUNCTION public.trust_score_from(
  p_helped        integer,  -- shout-outs this person helped complete
  p_posted_one    boolean,  -- has at least one completed shout-out as poster
  p_review_n      integer,  -- reviews received as the helper
  p_review_sum    integer,  -- sum of their stars
  p_abandoned     integer,  -- accepted, never completed, 30+ days old
  p_median_hours  numeric,  -- median time to accept (null = no history)
  p_months        integer,  -- full months since joining
  p_circle        integer,  -- accepted connections
  p_violations    integer,
  p_suspended     boolean
)
RETURNS smallint
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE WHEN coalesce(p_suspended, false) THEN 0::smallint ELSE
    greatest(0, least(100, round(
        -- jobs
        35 * (1 - power(0.85, greatest(0, p_helped) + CASE WHEN p_posted_one THEN 1 ELSE 0 END))
        -- reviews
      + CASE WHEN coalesce(p_review_n, 0) = 0 THEN 0 ELSE
          30 * (((p_review_sum + 12.0) / (p_review_n + 3)) - 1) / 4 * (p_review_n::numeric / (p_review_n + 2))
        END
        -- reliability
      + CASE WHEN p_helped + p_abandoned < 2 THEN 10
             ELSE 20.0 * p_helped / (p_helped + p_abandoned) END
        -- responsiveness
      + CASE WHEN p_median_hours IS NULL THEN 5
             WHEN p_median_hours < 2  THEN 10
             WHEN p_median_hours < 12 THEN 7
             WHEN p_median_hours < 48 THEN 4
             ELSE 0 END
        -- tenure & circle
      + least(3, greatest(0, p_months)) + CASE WHEN p_circle >= 5 THEN 2 ELSE 0 END
        -- penalties
      - 10 * greatest(0, coalesce(p_violations, 0))
    )))::smallint
  END;
$$;

CREATE OR REPLACE FUNCTION public.trust_tier_from(
  p_score smallint, p_helped integer, p_review_n integer, p_review_sum integer, p_current trust_tier
)
RETURNS trust_tier
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE
    WHEN p_current = 'Founding' THEN 'Founding'::trust_tier
    WHEN p_score >= 70 AND p_helped >= 10 AND p_review_n > 0
         AND p_review_sum::numeric / p_review_n >= 4.5 THEN 'Trusted'::trust_tier
    WHEN p_score >= 40 AND p_helped >= 3 THEN 'Connector'::trust_tier
    ELSE 'Member'::trust_tier
  END;
$$;

-- ─── Recalculate one person ──────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.recompute_trust(p_user uuid, p_notify boolean DEFAULT true)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_prof       profiles%ROWTYPE;
  v_helped     integer;
  v_posted     boolean;
  v_rev_n      integer;
  v_rev_sum    integer;
  v_abandoned  integer;
  v_median     numeric;
  v_circle     integer;
  v_months     integer;
  v_score      smallint;
  v_tier       trust_tier;
  v_rate       numeric;
BEGIN
  IF p_user IS NULL THEN RETURN; END IF;
  SELECT * INTO v_prof FROM profiles WHERE id = p_user;
  IF NOT FOUND THEN RETURN; END IF;

  SELECT count(*) INTO v_helped
  FROM shouts WHERE accepted_by_id = p_user AND status = 'completed' AND author_id <> p_user;

  SELECT EXISTS (
    SELECT 1 FROM shouts
    WHERE author_id = p_user AND status = 'completed'
      AND accepted_by_id IS NOT NULL AND accepted_by_id <> p_user
  ) INTO v_posted;

  -- Only reviews from the poster about this person's help.
  SELECT count(*), coalesce(sum(r.rating), 0) INTO v_rev_n, v_rev_sum
  FROM reviews r JOIN shouts s ON s.id = r.shout_id
  WHERE r.reviewee_id = p_user AND s.accepted_by_id = p_user AND r.reviewer_id = s.author_id;

  SELECT count(*) INTO v_abandoned
  FROM shouts
  WHERE accepted_by_id = p_user AND status = 'accepted' AND created_at < now() - interval '30 days';

  -- Time from posting to accepting (the chat opens on accept), last 20 jobs.
  SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY hrs) INTO v_median
  FROM (
    SELECT extract(epoch FROM (c.created_at - s.created_at)) / 3600.0 AS hrs
    FROM shouts s JOIN chats c ON c.shout_id = s.id
    WHERE s.accepted_by_id = p_user AND s.author_id <> p_user
    ORDER BY c.created_at DESC
    LIMIT 20
  ) t;

  SELECT count(*) INTO v_circle
  FROM connections
  WHERE status = 'accepted' AND (requester_id = p_user OR addressee_id = p_user);

  v_months := (extract(year FROM age(now(), coalesce(v_prof.joined_at, now()))) * 12
             + extract(month FROM age(now(), coalesce(v_prof.joined_at, now()))))::integer;

  v_score := trust_score_from(v_helped, v_posted, v_rev_n, v_rev_sum, v_abandoned,
                              v_median, v_months, v_circle, v_prof.violation_count, v_prof.is_suspended);
  v_tier  := trust_tier_from(v_score, v_helped, v_rev_n, v_rev_sum, v_prof.trust_tier);
  v_rate  := CASE WHEN v_helped + v_abandoned = 0 THEN 0
                  ELSE round(v_helped::numeric / (v_helped + v_abandoned), 2) END;

  UPDATE profiles
     SET trust_score = v_score,
         trust_tier = v_tier,
         total_completions = v_helped,
         completion_rate = v_rate,
         response_time_median_hours = round(v_median, 1)
   WHERE id = p_user
     AND (trust_score, trust_tier, total_completions, completion_rate, response_time_median_hours)
         IS DISTINCT FROM (v_score, v_tier, v_helped, v_rate, round(v_median, 1));

  IF p_notify AND v_tier <> v_prof.trust_tier AND v_tier IN ('Connector', 'Trusted')
     AND (v_prof.trust_tier = 'Member' OR (v_prof.trust_tier = 'Connector' AND v_tier = 'Trusted')) THEN
    PERFORM notify_user_safe(
      p_user, 'trust_tier_upgrade',
      'You''re now ' || CASE WHEN v_tier = 'Trusted' THEN 'Trusted' ELSE 'a Connector' END,
      'Your help is building trust in your network. Keep it up!',
      jsonb_build_object('tier', v_tier)
    );
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.recompute_trust(uuid, boolean) FROM public, anon, authenticated;

-- Never let a scoring problem break the write that caused it.
CREATE OR REPLACE FUNCTION public.recompute_trust_safe(p_user uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM recompute_trust(p_user);
EXCEPTION WHEN others THEN
  RAISE WARNING 'recompute_trust(%) failed: %', p_user, SQLERRM;
END;
$$;
REVOKE ALL ON FUNCTION public.recompute_trust_safe(uuid) FROM public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.refresh_all_trust_scores()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id uuid;
  v_n  integer := 0;
BEGIN
  FOR v_id IN SELECT id FROM profiles LOOP
    PERFORM recompute_trust_safe(v_id);
    v_n := v_n + 1;
  END LOOP;
  RETURN v_n;
END;
$$;
REVOKE ALL ON FUNCTION public.refresh_all_trust_scores() FROM public, anon, authenticated;

-- ─── When to recalculate ─────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.trust_on_shout_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status OR NEW.accepted_by_id IS DISTINCT FROM OLD.accepted_by_id THEN
    PERFORM recompute_trust_safe(NEW.author_id);
    PERFORM recompute_trust_safe(NEW.accepted_by_id);
    IF OLD.accepted_by_id IS DISTINCT FROM NEW.accepted_by_id THEN
      PERFORM recompute_trust_safe(OLD.accepted_by_id);
    END IF;
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trust_on_shout_change ON public.shouts;
CREATE TRIGGER trust_on_shout_change
  AFTER UPDATE ON public.shouts
  FOR EACH ROW EXECUTE FUNCTION public.trust_on_shout_change();

CREATE OR REPLACE FUNCTION public.trust_on_review()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM recompute_trust_safe(NEW.reviewee_id);
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trust_on_review ON public.reviews;
CREATE TRIGGER trust_on_review
  AFTER INSERT ON public.reviews
  FOR EACH ROW EXECUTE FUNCTION public.trust_on_review();

CREATE OR REPLACE FUNCTION public.trust_on_connection_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM recompute_trust_safe(OLD.requester_id);
    PERFORM recompute_trust_safe(OLD.addressee_id);
  ELSE
    PERFORM recompute_trust_safe(NEW.requester_id);
    PERFORM recompute_trust_safe(NEW.addressee_id);
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trust_on_connection_change ON public.connections;
CREATE TRIGGER trust_on_connection_change
  AFTER INSERT OR DELETE OR UPDATE OF status ON public.connections
  FOR EACH ROW EXECUTE FUNCTION public.trust_on_connection_change();

-- Moderation (violations, suspension) changes the score too.
CREATE OR REPLACE FUNCTION public.trust_on_moderation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM recompute_trust_safe(NEW.id);
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trust_on_moderation ON public.profiles;
CREATE TRIGGER trust_on_moderation
  AFTER UPDATE OF violation_count, is_suspended ON public.profiles
  FOR EACH ROW
  WHEN (OLD.violation_count IS DISTINCT FROM NEW.violation_count
        OR OLD.is_suspended IS DISTINCT FROM NEW.is_suspended)
  EXECUTE FUNCTION public.trust_on_moderation();

-- ─── Nightly refresh (tenure, abandoned jobs) ────────────────────────────────

CREATE EXTENSION IF NOT EXISTS pg_cron;

DO $$
BEGIN
  PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'refresh-trust-scores';
  PERFORM cron.schedule('refresh-trust-scores', '15 8 * * *', 'SELECT public.refresh_all_trust_scores()');
END $$;

-- ─── Backfill (quietly: no upgrade pushes for existing history) ──────────────

DO $$
DECLARE v_id uuid;
BEGIN
  FOR v_id IN SELECT id FROM public.profiles LOOP
    PERFORM public.recompute_trust(v_id, false);
  END LOOP;
END $$;
