-- Migration: Circle Feed visibility, accepting shouts, completing jobs safely.
--
-- 1. Circle Feed: your direct connections' active shout-outs are visible to
--    you, not only the ones you were matched to. Respects your own "Who can
--    shout-out to me" setting (can_shout_to), so "Nobody" still means nobody.
--    People further out still only see shouts they're matched to.
--
-- 2. accept_shout(): helpers couldn't actually accept. The "Authors update own
--    shouts" policy blocked their UPDATE (0 rows changed, no error), and no
--    chat was ever created. This does both, server-side, for a matched person
--    or a circle member.
--
-- 3. Security: create_chat_on_match and award_completion_points were callable
--    by anyone (including anon), which allowed creating chats between any users
--    and awarding unlimited points. Both are now server-only; the app uses
--    accept_shout() and complete_shout_job(), which check who's asking.

-- ─── 1. Circle Feed ──────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.is_in_my_circle(p_other uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT auth.uid() IS NOT NULL AND p_other IS NOT NULL AND EXISTS (
    SELECT 1 FROM connections c
    WHERE c.status = 'accepted'
      AND ((c.requester_id = auth.uid() AND c.addressee_id = p_other)
        OR (c.requester_id = p_other AND c.addressee_id = auth.uid()))
  );
$$;

REVOKE ALL ON FUNCTION public.is_in_my_circle(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.is_in_my_circle(uuid) TO authenticated;

-- Only ever answers for the signed-in user (can_shout_to itself stays
-- server-only so nobody can probe other people's settings).
CREATE OR REPLACE FUNCTION public.can_see_circle_shout(p_author uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_in_my_circle(p_author) AND public.can_shout_to(p_author, auth.uid());
$$;

REVOKE ALL ON FUNCTION public.can_see_circle_shout(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.can_see_circle_shout(uuid) TO authenticated;

DROP POLICY IF EXISTS "Circle sees active shouts" ON public.shouts;
CREATE POLICY "Circle sees active shouts"
  ON public.shouts FOR SELECT TO authenticated
  USING (status IN ('active', 'accepted') AND public.can_see_circle_shout(author_id));

-- ─── 2. Accept a shout (opens the chat) ──────────────────────────────────────

CREATE OR REPLACE FUNCTION public.accept_shout(p_shout_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  me      uuid := auth.uid();
  v_shout shouts%ROWTYPE;
  v_chat  uuid;
BEGIN
  IF me IS NULL THEN
    RAISE EXCEPTION 'not authenticated' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_shout FROM shouts WHERE id = p_shout_id FOR UPDATE;
  IF NOT FOUND
     OR v_shout.author_id = me
     OR NOT (
       me = ANY (coalesce(v_shout.matched_user_ids, '{}'))
       OR public.can_see_circle_shout(v_shout.author_id)
     ) THEN
    RAISE EXCEPTION 'shout not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_shout.status = 'accepted' AND v_shout.accepted_by_id = me THEN
    SELECT id INTO v_chat FROM chats WHERE shout_id = p_shout_id;
    RETURN v_chat; -- already yours: idempotent
  END IF;
  IF v_shout.status <> 'active' THEN
    RAISE EXCEPTION 'This shout-out is no longer open.' USING ERRCODE = 'P0001';
  END IF;

  UPDATE shouts
     SET status = 'accepted', accepted_by_id = me, updated_at = now()
   WHERE id = p_shout_id;

  INSERT INTO chats (shout_id, participant_ids)
  VALUES (p_shout_id, ARRAY[v_shout.author_id, me])
  ON CONFLICT (shout_id) DO UPDATE SET participant_ids = excluded.participant_ids, is_active = true
  RETURNING id INTO v_chat;

  INSERT INTO chat_messages (chat_id, sender_id, body, is_system_message, message_type)
  VALUES (
    v_chat, NULL,
    'Shout-out accepted. Your private chat is open. Keep messages about this job inside MyKonnect.',
    true, 'system'
  );

  RETURN v_chat;
END;
$$;

REVOKE ALL ON FUNCTION public.accept_shout(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.accept_shout(uuid) TO authenticated;

-- ─── 3. Complete the job (author only) ───────────────────────────────────────

CREATE OR REPLACE FUNCTION public.complete_shout_job(p_chat_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  me      uuid := auth.uid();
  v_chat  chats%ROWTYPE;
  v_shout shouts%ROWTYPE;
BEGIN
  IF me IS NULL THEN
    RAISE EXCEPTION 'not authenticated' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_chat FROM chats WHERE id = p_chat_id FOR UPDATE;
  IF NOT FOUND OR NOT (me = ANY (v_chat.participant_ids)) THEN
    RAISE EXCEPTION 'chat not found' USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_shout FROM shouts WHERE id = v_chat.shout_id FOR UPDATE;
  IF v_shout.author_id IS DISTINCT FROM me THEN
    RAISE EXCEPTION 'Only the person who posted the shout-out can mark it complete.' USING ERRCODE = '42501';
  END IF;
  IF v_shout.accepted_by_id IS NULL OR NOT (v_shout.accepted_by_id = ANY (v_chat.participant_ids)) THEN
    RAISE EXCEPTION 'Nobody has accepted this shout-out yet.' USING ERRCODE = 'P0001';
  END IF;

  UPDATE chats SET job_marked_complete = true WHERE id = p_chat_id;
  UPDATE shouts
     SET status = 'completed', completed_at = coalesce(completed_at, now()), updated_at = now()
   WHERE id = v_shout.id AND status <> 'completed';

  RETURN public.award_completion_points(p_chat_id); -- idempotent (points_awarded flag)
END;
$$;

REVOKE ALL ON FUNCTION public.complete_shout_job(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.complete_shout_job(uuid) TO authenticated;

-- ─── Fix award_completion_points ─────────────────────────────────────────────
-- It wrote reference_id as text into a uuid column, so every call failed and
-- no completion points were ever awarded. Same logic, correct type, pinned
-- search_path. Server-only (see below); the app goes through
-- complete_shout_job().

CREATE OR REPLACE FUNCTION public.award_completion_points(p_chat_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_chat      RECORD;
  v_shout     RECORD;
  v_fulfiller uuid;
  v_poster    uuid;
BEGIN
  SELECT * INTO v_chat FROM chats WHERE id = p_chat_id FOR UPDATE;
  IF NOT FOUND OR v_chat.points_awarded THEN
    RETURN false;
  END IF;

  SELECT author_id, accepted_by_id INTO v_shout FROM shouts WHERE id = v_chat.shout_id;
  v_poster    := v_shout.author_id;
  v_fulfiller := coalesce(
    v_shout.accepted_by_id,
    (SELECT pid FROM unnest(v_chat.participant_ids) AS t(pid) WHERE pid <> v_poster LIMIT 1)
  );
  IF v_poster IS NULL OR v_fulfiller IS NULL OR v_poster = v_fulfiller THEN
    RETURN false;
  END IF;

  -- +50 to the person who did the job
  UPDATE profiles SET konnect_points = konnect_points + 50 WHERE id = v_fulfiller;
  INSERT INTO points_ledger (user_id, event_type, delta, balance_after, reference_id, description)
  SELECT v_fulfiller, 'feedback_completion', 50, konnect_points, p_chat_id,
         'Job complete — 50 Konnect Points awarded'
  FROM profiles WHERE id = v_fulfiller;

  -- +20 to the person who asked
  UPDATE profiles SET konnect_points = konnect_points + 20 WHERE id = v_poster;
  INSERT INTO points_ledger (user_id, event_type, delta, balance_after, reference_id, description)
  SELECT v_poster, 'feedback_bonus', 20, konnect_points, p_chat_id,
         'Connection complete — 20 Konnect Points awarded'
  FROM profiles WHERE id = v_poster;

  UPDATE chats SET points_awarded = true, job_marked_complete = true WHERE id = p_chat_id;
  RETURN true;
END;
$$;

-- ─── Lock down the old helpers ───────────────────────────────────────────────

REVOKE ALL ON FUNCTION public.create_chat_on_match(uuid, uuid[]) FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION public.award_completion_points(uuid) FROM public, anon, authenticated;

-- Participants could also reset these flags directly and re-trigger awards.
-- Chats are now only changed by the functions above (plus marking read via
-- chat_messages), so drop the broad client UPDATE policy.
DROP POLICY IF EXISTS participants_update_chat ON public.chats;

-- The app used to bump chats.last_message_at itself after sending; do it here.
CREATE OR REPLACE FUNCTION public.touch_chat_last_message()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE chats SET last_message_at = NEW.created_at WHERE id = NEW.chat_id;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS touch_chat_last_message ON public.chat_messages;
CREATE TRIGGER touch_chat_last_message
  AFTER INSERT ON public.chat_messages
  FOR EACH ROW EXECUTE FUNCTION public.touch_chat_last_message();
