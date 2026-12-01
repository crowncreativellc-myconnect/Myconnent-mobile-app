-- Migration: enforce "Who can see my trust score" in the database, and award
-- feedback-channel points server-side.
--
-- 1. Trust score privacy
--    The setting was only applied in the app: profiles.trust_score was
--    readable by every signed-in user, parse-shout returned scores for
--    everyone on a trust path, and shouts.trust_path stored them.
--    • trust_score is removed from the column grant on profiles
--    • get_visible_trust_scores(ids) returns scores the caller may see
--      (can_view_trust_score: everyone / network / circle / only_me)
--    • get_contact_cards() masks the score the same way
--    • a trigger strips trust_score from shouts.trust_path (and existing
--      rows are cleaned); the app looks scores up with
--      get_visible_trust_scores instead
--
-- 2. Feedback channel points
--    "Mark Complete" tried to insert points_ledger rows and update both
--    users' konnect_points from the app, which RLS and the column guard
--    rightly reject, so it always failed. complete_feedback_channel() does
--    it atomically, once. Participants can no longer UPDATE
--    feedback_channels directly (they could have reset points_awarded).

-- ─── 1. Trust score ─────────────────────────────────────────────────────────
REVOKE SELECT (trust_score) ON public.profiles FROM authenticated;

CREATE OR REPLACE FUNCTION public.get_visible_trust_scores(ids uuid[])
RETURNS TABLE (id uuid, trust_score smallint)
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT p.id, p.trust_score
  FROM profiles p
  WHERE p.id = ANY (ids)
    AND public.can_view_trust_score(auth.uid(), p.id);
$$;

REVOKE ALL ON FUNCTION public.get_visible_trust_scores(uuid[]) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.get_visible_trust_scores(uuid[]) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_contact_cards(p_shout_id uuid)
RETURNS TABLE (
  id          uuid,
  full_name   text,
  email       text,
  headline    text,
  avatar_url  text,
  trust_tier  text,
  trust_score smallint
)
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT p.id, p.full_name, p.email, p.headline, p.avatar_url, p.trust_tier::text,
         CASE WHEN public.can_view_trust_score(auth.uid(), p.id) THEN p.trust_score END
  FROM connection_approvals ca
  JOIN profiles p ON p.id IN (ca.requester_id, ca.matched_user_id)
  WHERE ca.shout_id = p_shout_id
    AND ca.both_approved
    AND auth.uid() IN (ca.requester_id, ca.matched_user_id);
$$;

-- Strip trust_score from every hop stored in shouts.trust_path.
CREATE OR REPLACE FUNCTION public.strip_trust_path_scores(path jsonb)
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE
    WHEN path IS NULL OR jsonb_typeof(path) <> 'array' THEN path
    ELSE coalesce(
      (SELECT jsonb_agg(CASE WHEN jsonb_typeof(h) = 'object' THEN h - 'trust_score' ELSE h END ORDER BY ord)
       FROM jsonb_array_elements(path) WITH ORDINALITY AS t(h, ord)),
      '[]'::jsonb)
  END;
$$;

CREATE OR REPLACE FUNCTION public.shouts_strip_trust_path_scores()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.trust_path := public.strip_trust_path_scores(NEW.trust_path);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS shouts_strip_trust_path_scores ON public.shouts;
CREATE TRIGGER shouts_strip_trust_path_scores
  BEFORE INSERT OR UPDATE OF trust_path ON public.shouts
  FOR EACH ROW
  EXECUTE FUNCTION public.shouts_strip_trust_path_scores();

UPDATE public.shouts
   SET trust_path = public.strip_trust_path_scores(trust_path)
 WHERE trust_path IS NOT NULL
   AND trust_path::text LIKE '%"trust_score"%';

-- ─── 2. Feedback channel completion ─────────────────────────────────────────
-- Closes the channel and awards points once:
--   matched user (helper)  +50 completion
--   requester              +20 feedback_completion
--   both                   +10 feedback_bonus if any non-system message was sent
-- Returns true if points were awarded by this call, false if already done.
CREATE OR REPLACE FUNCTION public.complete_feedback_channel(p_shout_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  me           uuid := auth.uid();
  ch           feedback_channels;
  v_requester  uuid;
  v_matched    uuid;
  has_messages boolean;
  bal          integer;
BEGIN
  IF me IS NULL THEN
    RAISE EXCEPTION 'complete_feedback_channel: not authenticated';
  END IF;

  SELECT requester_id, matched_user_id INTO v_requester, v_matched
  FROM connection_approvals WHERE shout_id = p_shout_id;
  IF v_requester IS NULL OR me NOT IN (v_requester, v_matched) THEN
    RAISE EXCEPTION 'complete_feedback_channel: not a participant';
  END IF;

  SELECT * INTO ch FROM feedback_channels WHERE shout_id = p_shout_id FOR UPDATE;
  IF ch.id IS NULL THEN
    RAISE EXCEPTION 'complete_feedback_channel: no feedback channel for this shout';
  END IF;

  UPDATE feedback_channels SET is_active = false WHERE id = ch.id;

  IF ch.points_awarded THEN
    RETURN false;
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM feedback_messages WHERE shout_id = p_shout_id AND NOT is_system_message
  ) INTO has_messages;

  -- Helper (matched user)
  UPDATE profiles SET konnect_points = konnect_points + 50 WHERE id = v_matched RETURNING konnect_points INTO bal;
  INSERT INTO points_ledger (user_id, event_type, delta, balance_after, reference_id, description)
  VALUES (v_matched, 'completion', 50, bal, p_shout_id, 'Fulfilled a shout-out connection');
  IF has_messages THEN
    UPDATE profiles SET konnect_points = konnect_points + 10 WHERE id = v_matched RETURNING konnect_points INTO bal;
    INSERT INTO points_ledger (user_id, event_type, delta, balance_after, reference_id, description)
    VALUES (v_matched, 'feedback_bonus', 10, bal, p_shout_id, 'Feedback channel engagement bonus');
  END IF;

  -- Requester
  UPDATE profiles SET konnect_points = konnect_points + 20 WHERE id = v_requester RETURNING konnect_points INTO bal;
  INSERT INTO points_ledger (user_id, event_type, delta, balance_after, reference_id, description)
  VALUES (v_requester, 'feedback_completion', 20, bal, p_shout_id, 'Completed the connection loop');
  IF has_messages THEN
    UPDATE profiles SET konnect_points = konnect_points + 10 WHERE id = v_requester RETURNING konnect_points INTO bal;
    INSERT INTO points_ledger (user_id, event_type, delta, balance_after, reference_id, description)
    VALUES (v_requester, 'feedback_bonus', 10, bal, p_shout_id, 'Feedback channel engagement bonus');
  END IF;

  UPDATE feedback_channels SET points_awarded = true WHERE id = ch.id;
  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.complete_feedback_channel(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.complete_feedback_channel(uuid) TO authenticated;

-- Only complete_feedback_channel changes is_active / points_awarded now.
REVOKE UPDATE ON public.feedback_channels FROM authenticated;
