-- Migration: push notifications.
--
-- Flow:
--   app event (insert/update) → trigger → notify_user()
--     → row in public.notifications (history + preferences check)
--     → pg_net POST to the push-dispatch edge function with only the
--       notification id and a shared secret (from Vault)
--     → push-dispatch sends to the user's devices via Expo and prunes dead tokens.
--
-- Replaces the never-applied add_push_token.sql (profiles.expo_push_token)
-- with a push_tokens table, so one account can have several devices and a
-- device that changes hands moves to its new owner.
--
-- Nothing here can fail the write that triggered it: every notify call is
-- wrapped so errors only raise a WARNING.
--
-- One-time setup after applying (values are NOT in this file):
--   select vault.create_secret('<random>', 'push_dispatch_secret');
--   select vault.create_secret('https://<ref>.supabase.co/functions/v1/push-dispatch', 'push_dispatch_url');
--   supabase secrets set PUSH_DISPATCH_SECRET=<same random>
-- Until both Vault secrets exist, notifications are recorded but not pushed.

CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;

-- ─── Device tokens (server only) ─────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.push_tokens (
  token       text PRIMARY KEY,
  user_id     uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  platform    text CHECK (platform IN ('ios', 'android')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS push_tokens_user_idx ON public.push_tokens (user_id);

ALTER TABLE public.push_tokens ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.push_tokens FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.register_push_token(p_token text, p_platform text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not authenticated' USING ERRCODE = '42501';
  END IF;
  IF p_token IS NULL OR p_token !~ '^Expo(nent)?PushToken\[[A-Za-z0-9_-]{10,200}\]$' THEN
    RAISE EXCEPTION 'invalid push token' USING ERRCODE = '22023';
  END IF;
  INSERT INTO push_tokens (token, user_id, platform, updated_at)
  VALUES (p_token, auth.uid(), CASE WHEN p_platform IN ('ios', 'android') THEN p_platform END, now())
  ON CONFLICT (token) DO UPDATE
    SET user_id = excluded.user_id, platform = excluded.platform, updated_at = now();
END;
$$;

CREATE OR REPLACE FUNCTION public.unregister_push_token(p_token text)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  DELETE FROM push_tokens WHERE token = p_token AND user_id = auth.uid();
$$;

REVOKE ALL ON FUNCTION public.register_push_token(text, text) FROM public, anon;
REVOKE ALL ON FUNCTION public.unregister_push_token(text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.register_push_token(text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.unregister_push_token(text) TO authenticated;

-- ─── Preferences ─────────────────────────────────────────────────────────────
-- Keys (missing = default; mirror src/lib/notificationPrefs.ts):
--   messages, shoutMatched, shoutAccepted, connectionRequest, reviewReceived → on
--   pointsEarned → off
-- Users edit their own row; the column isn't granted to other users (profiles
-- SELECT is per column), so it's only visible via get_my_profile().

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS notification_prefs jsonb NOT NULL DEFAULT '{}'::jsonb;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'profiles_notification_prefs_object') THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_notification_prefs_object CHECK (jsonb_typeof(notification_prefs) = 'object');
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.notification_pref_for_type(p_type text)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE p_type
    WHEN 'chat_message'    THEN 'messages'
    WHEN 'shout_match'     THEN 'shoutMatched'
    WHEN 'shout_accepted'  THEN 'shoutAccepted'
    WHEN 'circle_request'  THEN 'connectionRequest'
    WHEN 'circle_joined'   THEN 'connectionRequest'
    WHEN 'review_received' THEN 'reviewReceived'
    WHEN 'points_earned'   THEN 'pointsEarned'
  END;
$$;

-- ─── Notification history ────────────────────────────────────────────────────
-- Replaces the original, never-used notifications table (enum type, no push
-- tracking). Only done while it's empty, so no history can be lost.

DO $$
BEGIN
  IF to_regclass('public.notifications') IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'notifications' AND column_name = 'push_status'
     ) THEN
    IF EXISTS (SELECT 1 FROM public.notifications) THEN
      RAISE EXCEPTION 'public.notifications has rows; migrate them before replacing the table';
    END IF;
    DROP TABLE public.notifications;
  END IF;
END $$;

DROP TYPE IF EXISTS public.notification_type;

CREATE TABLE IF NOT EXISTS public.notifications (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  type         text NOT NULL,
  title        text NOT NULL,
  body         text NOT NULL,
  data         jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at   timestamptz NOT NULL DEFAULT now(),
  read_at      timestamptz,
  -- pending → sending → sent | failed | no_device ; muted = turned off in Settings
  push_status  text NOT NULL DEFAULT 'pending'
                 CHECK (push_status IN ('pending', 'sending', 'sent', 'failed', 'no_device', 'muted')),
  push_sent_at timestamptz
);
CREATE INDEX IF NOT EXISTS notifications_user_idx ON public.notifications (user_id, created_at DESC);

ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users read own notifications" ON public.notifications;
CREATE POLICY "Users read own notifications"
  ON public.notifications FOR SELECT TO authenticated
  USING (auth.uid() = user_id);
REVOKE ALL ON public.notifications FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.notifications FROM authenticated;
GRANT SELECT ON public.notifications TO authenticated;

-- ─── notify_user: record + dispatch (server only) ────────────────────────────

CREATE OR REPLACE FUNCTION public.notify_user(
  p_user  uuid,
  p_type  text,
  p_title text,
  p_body  text,
  p_data  jsonb DEFAULT '{}'::jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_prefs   jsonb;
  v_key     text := notification_pref_for_type(p_type);
  v_default boolean := p_type <> 'points_earned';
  v_enabled boolean;
  v_id      uuid;
  v_url     text;
  v_secret  text;
BEGIN
  IF p_user IS NULL THEN RETURN; END IF;

  SELECT notification_prefs INTO v_prefs FROM profiles WHERE id = p_user;
  IF NOT FOUND THEN RETURN; END IF;

  v_enabled := CASE
    WHEN v_key IS NULL THEN true
    WHEN jsonb_typeof(v_prefs -> v_key) = 'boolean' THEN (v_prefs ->> v_key)::boolean
    ELSE v_default
  END;

  INSERT INTO notifications (user_id, type, title, body, data, push_status)
  VALUES (
    p_user, p_type, left(p_title, 120), left(p_body, 240),
    coalesce(p_data, '{}'::jsonb) || jsonb_build_object('type', p_type),
    CASE WHEN v_enabled THEN 'pending' ELSE 'muted' END
  )
  RETURNING id INTO v_id;

  IF NOT v_enabled THEN RETURN; END IF;

  SELECT decrypted_secret INTO v_url    FROM vault.decrypted_secrets WHERE name = 'push_dispatch_url';
  SELECT decrypted_secret INTO v_secret FROM vault.decrypted_secrets WHERE name = 'push_dispatch_secret';
  IF v_url IS NULL OR v_secret IS NULL THEN RETURN; END IF;

  PERFORM net.http_post(
    url     := v_url,
    body    := jsonb_build_object('notification_id', v_id),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', v_secret),
    timeout_milliseconds := 10000
  );
END;
$$;

REVOKE ALL ON FUNCTION public.notify_user(uuid, text, text, text, jsonb) FROM public, anon, authenticated;

-- Never let a notification problem break the write that caused it.
CREATE OR REPLACE FUNCTION public.notify_user_safe(
  p_user uuid, p_type text, p_title text, p_body text, p_data jsonb DEFAULT '{}'::jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM notify_user(p_user, p_type, p_title, p_body, p_data);
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'notify_user(%, %) failed: %', p_user, p_type, SQLERRM;
END;
$$;

REVOKE ALL ON FUNCTION public.notify_user_safe(uuid, text, text, text, jsonb) FROM public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.first_name(p_name text)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT coalesce(nullif(split_part(trim(coalesce(p_name, '')), ' ', 1), ''), 'Someone');
$$;

-- ─── Event triggers ──────────────────────────────────────────────────────────

-- Circle: request to an existing user (sent or nudged), and "X joined".
CREATE OR REPLACE FUNCTION public.notify_circle_invite_events()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_invitee uuid;
  v_inviter_name text;
  v_joined_name text;
BEGIN
  -- Sent (→ pending) or nudged while pending: tell the invitee if they're
  -- already a MyKonnect user and not yet connected.
  IF NEW.status = 'pending' AND NEW.invitee_email IS NOT NULL AND (
       TG_OP = 'INSERT'
       OR OLD.status IS DISTINCT FROM 'pending'
       OR NEW.last_nudged_at IS DISTINCT FROM OLD.last_nudged_at
     ) THEN
    SELECT u.id INTO v_invitee
    FROM auth.users u
    JOIN profiles p ON p.id = u.id
    WHERE lower(u.email) = lower(NEW.invitee_email)
      AND u.email_confirmed_at IS NOT NULL
      AND u.id <> NEW.inviter_id
    LIMIT 1;

    IF v_invitee IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM connections c
      WHERE (c.requester_id = NEW.inviter_id AND c.addressee_id = v_invitee)
         OR (c.requester_id = v_invitee AND c.addressee_id = NEW.inviter_id)
    ) THEN
      SELECT full_name INTO v_inviter_name FROM profiles WHERE id = NEW.inviter_id;
      PERFORM notify_user_safe(
        v_invitee, 'circle_request',
        'New circle request',
        coalesce(v_inviter_name, 'Someone') || ' added you to their Circle of Trust.',
        jsonb_build_object('invite_id', NEW.id)
      );
    END IF;
  END IF;

  -- Joined: tell the inviter.
  IF NEW.status = 'joined' AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'joined') THEN
    SELECT full_name INTO v_joined_name FROM profiles WHERE id = NEW.joined_user_id;
    PERFORM notify_user_safe(
      NEW.inviter_id, 'circle_joined',
      coalesce(v_joined_name, NEW.invitee_name) || ' joined your circle',
      'They''re now in your Circle of Trust.',
      '{}'::jsonb
    );
  END IF;

  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS notify_circle_invite_events ON public.circle_invites;
CREATE TRIGGER notify_circle_invite_events
  AFTER INSERT OR UPDATE ON public.circle_invites
  FOR EACH ROW EXECUTE FUNCTION public.notify_circle_invite_events();

-- Shouts: matched people when posted; the author when someone accepts.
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
          first_name(v_author_name) || ' could use your help',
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

DROP TRIGGER IF EXISTS notify_shout_events ON public.shouts;
CREATE TRIGGER notify_shout_events
  AFTER INSERT OR UPDATE ON public.shouts
  FOR EACH ROW EXECUTE FUNCTION public.notify_shout_events();

-- Chat: everyone in the chat except the sender.
CREATE OR REPLACE FUNCTION public.notify_chat_message()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_chat chats%ROWTYPE;
  v_sender text;
  v_uid uuid;
BEGIN
  IF NEW.sender_id IS NULL OR coalesce(NEW.is_system_message, false) OR coalesce(NEW.is_flagged, false) THEN
    RETURN NULL;
  END IF;
  SELECT * INTO v_chat FROM chats WHERE id = NEW.chat_id;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT full_name INTO v_sender FROM profiles WHERE id = NEW.sender_id;

  FOREACH v_uid IN ARRAY coalesce(v_chat.participant_ids, '{}') LOOP
    CONTINUE WHEN v_uid = NEW.sender_id;
    PERFORM notify_user_safe(
      v_uid, 'chat_message',
      coalesce(v_sender, 'New message'),
      coalesce(nullif(left(NEW.body, 140), ''), 'Sent you a message'),
      jsonb_build_object('shout_id', v_chat.shout_id, 'chat_id', v_chat.id)
    );
  END LOOP;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS notify_chat_message ON public.chat_messages;
CREATE TRIGGER notify_chat_message
  AFTER INSERT ON public.chat_messages
  FOR EACH ROW EXECUTE FUNCTION public.notify_chat_message();

-- Reviews: the person reviewed.
CREATE OR REPLACE FUNCTION public.notify_review_received()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_name text;
BEGIN
  IF NEW.reviewee_id IS NULL OR NEW.reviewee_id = NEW.reviewer_id THEN RETURN NULL; END IF;
  SELECT full_name INTO v_name FROM profiles WHERE id = NEW.reviewer_id;
  PERFORM notify_user_safe(
    NEW.reviewee_id, 'review_received',
    first_name(v_name) || ' left you a review',
    repeat('★', greatest(least(coalesce(NEW.rating, 0), 5), 0)) || ' Tap to read it.',
    jsonb_build_object('shout_id', NEW.shout_id)
  );
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS notify_review_received ON public.reviews;
CREATE TRIGGER notify_review_received
  AFTER INSERT ON public.reviews
  FOR EACH ROW EXECUTE FUNCTION public.notify_review_received();

-- Points (off by default).
CREATE OR REPLACE FUNCTION public.notify_points_earned()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF coalesce(NEW.delta, 0) <= 0 THEN RETURN NULL; END IF;
  PERFORM notify_user_safe(
    NEW.user_id, 'points_earned',
    '+' || NEW.delta || ' Konnect Points',
    coalesce(nullif(NEW.description, ''), 'Nice work!'),
    '{}'::jsonb
  );
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS notify_points_earned ON public.points_ledger;
CREATE TRIGGER notify_points_earned
  AFTER INSERT ON public.points_ledger
  FOR EACH ROW EXECUTE FUNCTION public.notify_points_earned();
