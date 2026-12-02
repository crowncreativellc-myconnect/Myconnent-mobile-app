-- Migration: "Ask <name>" — direct shout-outs.
--
-- A direct ask goes to one person (matched_user_ids = [them]) and is private
-- to the two of them: it's left out of the Circle Feed rule, so the rest of
-- the author's circle doesn't see it. Everything else (Respond → chat →
-- complete, notifications, the recipient's "Who can shout-out to me"
-- setting via the privacy trigger) works as for any shout-out.

ALTER TABLE public.shouts
  ADD COLUMN IF NOT EXISTS is_direct boolean NOT NULL DEFAULT false;

DROP POLICY IF EXISTS "Circle sees active shouts" ON public.shouts;
CREATE POLICY "Circle sees active shouts"
  ON public.shouts FOR SELECT TO authenticated
  USING (
    status IN ('active', 'accepted')
    AND NOT is_direct
    AND public.can_see_circle_shout(author_id)
  );

-- accept_shout lets circle members accept non-direct shouts; a direct ask can
-- only be accepted by the person it was sent to.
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
       OR (NOT v_shout.is_direct AND public.can_see_circle_shout(v_shout.author_id))
     ) THEN
    RAISE EXCEPTION 'shout not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_shout.status = 'accepted' AND v_shout.accepted_by_id = me THEN
    SELECT id INTO v_chat FROM chats WHERE shout_id = p_shout_id;
    RETURN v_chat;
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

-- Direct asks read differently in the notification: "Ava asked you for help".
CREATE OR REPLACE FUNCTION public.notify_shout_events()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_author_name text;
  v_name text;
  v_uid uuid;
  v_new_ids uuid[];
BEGIN
  IF NEW.status = 'active' THEN
    v_new_ids := ARRAY(
      SELECT DISTINCT x FROM unnest(coalesce(NEW.matched_user_ids, '{}')) x
      WHERE x <> NEW.author_id
        AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'active'
             OR NOT (x = ANY (coalesce(OLD.matched_user_ids, '{}'))))
    );
    IF array_length(v_new_ids, 1) > 0 THEN
      SELECT full_name INTO v_author_name FROM profiles WHERE id = NEW.author_id;
      FOREACH v_uid IN ARRAY v_new_ids LOOP
        PERFORM notify_user_safe(
          v_uid, 'shout_match',
          first_name(v_author_name) || CASE WHEN NEW.is_direct THEN ' asked you for help' ELSE ' could use your help' END,
          coalesce(nullif(left(coalesce(NEW.draft_text, NEW.raw_text), 140), ''), 'Tap to see their shout-out.'),
          jsonb_build_object('shout_id', NEW.id)
        );
      END LOOP;
    END IF;
  END IF;

  IF TG_OP = 'UPDATE' AND NEW.status = 'accepted' AND OLD.status IS DISTINCT FROM 'accepted'
     AND NEW.accepted_by_id IS NOT NULL AND NEW.accepted_by_id <> NEW.author_id THEN
    SELECT full_name INTO v_name FROM profiles WHERE id = NEW.accepted_by_id;
    PERFORM notify_user_safe(
      NEW.author_id, 'shout_accepted',
      first_name(v_name) || ' accepted your shout-out',
      coalesce(nullif(left(coalesce(NEW.draft_text, NEW.raw_text), 140), ''), 'Tap to see the details.'),
      jsonb_build_object('shout_id', NEW.id)
    );
  END IF;

  RETURN NULL;
END;
$$;

