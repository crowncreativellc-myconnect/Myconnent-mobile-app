-- ─── 20261123_privacy_settings.sql ──────────────────────────────────────────
-- Settings → Privacy & Trust. Every option is stored on profiles and enforced
-- here in the database, not only in the app:
--
--   trust_score_visibility   who sees my trust score
--     everyone | network (≤2nd degree) | circle (1st degree) | only_me
--     → visible_trust_score_ids(ids) tells the app which scores it may show.
--
--   shout_permission         who can send me a shout-out (= be matched to me)
--     anyone | network (≤2nd degree, incl. shared-contact bridges)
--            | circle (1st degree) | nobody (paused)
--     → parse-shout skips people who don't allow it, and the
--       shouts_enforce_recipient_privacy trigger strips them from
--       matched_user_ids even if a client tries to add them directly.
--
--   review_visibility        who can read my written reviews
--     everyone | circle | score_only (average + count only) | only_me
--     → reviews RLS + get_review_summary().
--
--   contact_discovery        let people who have me in their contacts find me
--     true | false
--     → get_contact_bridged_users() and shout matching skip opted-out users.
--
-- Defaults keep today's behaviour for score + shouts (everyone could already
-- see scores and be matched up to the subscription's degree cap). Reviews
-- default to score_only: written reviews were already private to the two
-- parties, and the average is new.
--
-- Option lists mirror src/lib/privacySettings.ts — keep them in sync.
-- ─────────────────────────────────────────────────────────────────────────────

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS trust_score_visibility text NOT NULL DEFAULT 'everyone'
    CHECK (trust_score_visibility IN ('everyone', 'network', 'circle', 'only_me')),
  ADD COLUMN IF NOT EXISTS shout_permission text NOT NULL DEFAULT 'anyone'
    CHECK (shout_permission IN ('anyone', 'network', 'circle', 'nobody')),
  ADD COLUMN IF NOT EXISTS review_visibility text NOT NULL DEFAULT 'score_only'
    CHECK (review_visibility IN ('everyone', 'circle', 'score_only', 'only_me')),
  ADD COLUMN IF NOT EXISTS contact_discovery boolean NOT NULL DEFAULT true;

-- ─── Helpers ────────────────────────────────────────────────────────────────

-- Shortest connection degree between two users (1..max_degree), or NULL.
-- SECURITY DEFINER because connections RLS only shows a user their own rows;
-- it returns a single number, never the path.
CREATE OR REPLACE FUNCTION public.connection_degree(a uuid, b uuid, max_degree integer DEFAULT 2)
RETURNS integer
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT CASE
    WHEN a IS NULL OR b IS NULL THEN NULL
    WHEN a = b THEN 0
    ELSE (SELECT min(w.degree) FROM public.get_connections_at_degree(a, max_degree) w WHERE w.profile_id = b)
  END;
$$;

REVOKE ALL ON FUNCTION public.connection_degree(uuid, uuid, integer) FROM public, anon, authenticated;

-- True when two users share at least one hashed contact and the recipient
-- allows being found that way.
CREATE OR REPLACE FUNCTION public.shares_contact_bridge(a uuid, b uuid)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.hashed_contacts x
    JOIN public.hashed_contacts y ON y.hash = x.hash AND y.hash_type = x.hash_type
    JOIN public.profiles pb ON pb.id = b
    WHERE x.user_id = a AND y.user_id = b AND pb.contact_discovery
  );
$$;

REVOKE ALL ON FUNCTION public.shares_contact_bridge(uuid, uuid) FROM public, anon, authenticated;

-- ─── Trust score visibility ─────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.can_view_trust_score(viewer uuid, owner uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
DECLARE
  setting text;
BEGIN
  IF viewer IS NULL OR owner IS NULL THEN RETURN false; END IF;
  IF viewer = owner THEN RETURN true; END IF;
  SELECT trust_score_visibility INTO setting FROM public.profiles WHERE id = owner;
  RETURN CASE setting
    WHEN 'everyone' THEN true
    WHEN 'network'  THEN public.connection_degree(owner, viewer, 2) IS NOT NULL
    WHEN 'circle'   THEN public.connection_degree(owner, viewer, 1) IS NOT NULL
    ELSE false
  END;
END;
$$;

REVOKE ALL ON FUNCTION public.can_view_trust_score(uuid, uuid) FROM public, anon, authenticated;

-- Of the given profile ids, the ones whose trust score the caller may see.
CREATE OR REPLACE FUNCTION public.visible_trust_score_ids(ids uuid[])
RETURNS SETOF uuid
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT DISTINCT id
  FROM unnest(ids) AS id
  WHERE public.can_view_trust_score(auth.uid(), id);
$$;

REVOKE ALL ON FUNCTION public.visible_trust_score_ids(uuid[]) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.visible_trust_score_ids(uuid[]) TO authenticated;

-- ─── Who can shout-out to me ────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.can_shout_to(author uuid, recipient uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
DECLARE
  setting text;
BEGIN
  IF author IS NULL OR recipient IS NULL OR author = recipient THEN RETURN false; END IF;
  SELECT shout_permission INTO setting FROM public.profiles WHERE id = recipient;
  RETURN CASE setting
    WHEN 'anyone'  THEN true
    WHEN 'network' THEN public.connection_degree(recipient, author, 2) IS NOT NULL
                        OR public.shares_contact_bridge(author, recipient)
    WHEN 'circle'  THEN public.connection_degree(recipient, author, 1) IS NOT NULL
    ELSE false -- 'nobody' or unknown recipient
  END;
END;
$$;

REVOKE ALL ON FUNCTION public.can_shout_to(uuid, uuid) FROM public, anon, authenticated;

-- Drops anyone from matched_user_ids who doesn't accept shouts from the author.
CREATE OR REPLACE FUNCTION public.shouts_enforce_recipient_privacy()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.matched_user_ids IS NULL OR cardinality(NEW.matched_user_ids) = 0 THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.matched_user_ids IS NOT DISTINCT FROM OLD.matched_user_ids THEN
    RETURN NEW;
  END IF;

  NEW.matched_user_ids := COALESCE(ARRAY(
    SELECT m
    FROM unnest(NEW.matched_user_ids) WITH ORDINALITY AS t(m, ord)
    WHERE public.can_shout_to(NEW.author_id, m)
    ORDER BY ord
  ), '{}');
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS shouts_enforce_recipient_privacy ON public.shouts;
CREATE TRIGGER shouts_enforce_recipient_privacy
  BEFORE INSERT OR UPDATE OF matched_user_ids ON public.shouts
  FOR EACH ROW EXECUTE FUNCTION public.shouts_enforce_recipient_privacy();

-- ─── Review visibility ──────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.can_read_reviews_of(viewer uuid, reviewee uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
DECLARE
  setting text;
BEGIN
  IF viewer IS NULL OR reviewee IS NULL THEN RETURN false; END IF;
  IF viewer = reviewee THEN RETURN true; END IF;
  SELECT review_visibility INTO setting FROM public.profiles WHERE id = reviewee;
  RETURN CASE setting
    WHEN 'everyone' THEN true
    WHEN 'circle'   THEN public.connection_degree(reviewee, viewer, 1) IS NOT NULL
    ELSE false -- score_only / only_me: no written reviews for others
  END;
END;
$$;

REVOKE ALL ON FUNCTION public.can_read_reviews_of(uuid, uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.can_read_reviews_of(uuid, uuid) TO authenticated;

-- The two parties keep their existing access ("Review parties see review");
-- this adds read access for others only when the reviewee allows it.
DROP POLICY IF EXISTS "Reviews visible per reviewee privacy" ON public.reviews;
CREATE POLICY "Reviews visible per reviewee privacy"
  ON public.reviews FOR SELECT
  TO authenticated
  USING (public.can_read_reviews_of(auth.uid(), reviewee_id));

-- Average rating + count. Everyone sees it unless the reviewee chose only_me.
CREATE OR REPLACE FUNCTION public.get_review_summary(p_user uuid)
RETURNS TABLE (average_rating numeric, review_count integer, can_read_reviews boolean)
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
DECLARE
  setting text;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'get_review_summary: not authenticated'; END IF;
  SELECT review_visibility INTO setting FROM public.profiles WHERE id = p_user;
  IF setting IS NULL OR (setting = 'only_me' AND auth.uid() <> p_user) THEN
    RETURN;
  END IF;
  RETURN QUERY
    SELECT round(avg(r.rating)::numeric, 1), count(*)::int, public.can_read_reviews_of(auth.uid(), p_user)
    FROM public.reviews r
    WHERE r.reviewee_id = p_user;
END;
$$;

REVOKE ALL ON FUNCTION public.get_review_summary(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.get_review_summary(uuid) TO authenticated;

-- ─── Contact discovery ──────────────────────────────────────────────────────
-- Same as 20260810_network_bootstrap.sql, but skips users who turned off
-- "Let people in my contacts find me".
CREATE OR REPLACE FUNCTION public.get_contact_bridged_users(start_user_id uuid)
RETURNS TABLE (profile_id uuid, shared_count int)
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR auth.uid() <> start_user_id THEN
    RAISE EXCEPTION 'get_contact_bridged_users: caller must be the target user';
  END IF;

  RETURN QUERY
  SELECT other.user_id AS profile_id, COUNT(*)::int AS shared_count
  FROM public.hashed_contacts mine
  JOIN public.hashed_contacts other
    ON other.hash = mine.hash
   AND other.hash_type = mine.hash_type
   AND other.user_id <> mine.user_id
  JOIN public.profiles p ON p.id = other.user_id AND p.contact_discovery
  WHERE mine.user_id = start_user_id
  GROUP BY other.user_id;
END;
$$;

REVOKE ALL ON FUNCTION public.get_contact_bridged_users(uuid) FROM public;
GRANT EXECUTE ON FUNCTION public.get_contact_bridged_users(uuid) TO authenticated;
