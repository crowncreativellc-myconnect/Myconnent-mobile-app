-- ─── 20261118_circle_invites.sql ────────────────────────────────────────────
-- Circle of Trust onboarding: per-person email invites with status tracking
-- and rate-limited nudges.
--
--   circle_invites        one row per (inviter, invitee email)
--     status: draft   → picked in the app, no email sent yet
--             pending → invite email sent (only the circle-invites edge
--                       function, using the service role, can set this)
--             joined  → invitee signed up / accepted
--             removed → inviter took them out of their circle
--
-- Clients only READ this table directly. All writes go through the
-- SECURITY DEFINER functions below or the circle-invites edge function, so
-- the nudge limits and "nobody is emailed until Send/Nudge" can't be bypassed.
--
-- Nudge limits mirror src/lib/circleInvites.ts — keep them in sync:
--   pending only · ≥24h since the last email to that person · max 3 nudges.
-- ─────────────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.circle_invites (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  inviter_id      uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  invitee_name    text NOT NULL CHECK (char_length(invitee_name) BETWEEN 1 AND 120),
  invitee_email   text NOT NULL CHECK (
                    invitee_email = lower(invitee_email)
                    AND invitee_email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
                  ),
  -- 32 hex chars (122 random bits). Used in the invite link.
  token           text NOT NULL UNIQUE DEFAULT replace(gen_random_uuid()::text, '-', ''),
  status          text NOT NULL DEFAULT 'draft'
                    CHECK (status IN ('draft', 'pending', 'joined', 'removed')),
  invited_at      timestamptz,
  joined_user_id  uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  joined_at       timestamptz,
  nudge_count     integer NOT NULL DEFAULT 0 CHECK (nudge_count BETWEEN 0 AND 3),
  last_nudged_at  timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT circle_invites_unique_person UNIQUE (inviter_id, invitee_email)
);

CREATE INDEX IF NOT EXISTS circle_invites_inviter_idx ON public.circle_invites(inviter_id);
CREATE INDEX IF NOT EXISTS circle_invites_email_idx   ON public.circle_invites(invitee_email);

ALTER TABLE public.circle_invites ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Inviters read own circle invites"
  ON public.circle_invites FOR SELECT
  TO authenticated
  USING (auth.uid() = inviter_id);

REVOKE ALL ON public.circle_invites FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.circle_invites FROM authenticated;
GRANT SELECT ON public.circle_invites TO authenticated;

COMMENT ON COLUMN public.profiles.contacts_onboarded IS
  'True once the user has finished (or skipped) first-run Circle of Trust onboarding.';

-- Live updates so the inviter's Home screen flips to "Joined" immediately.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (
       SELECT 1 FROM pg_publication_tables
       WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'circle_invites'
     ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.circle_invites;
  END IF;
END;
$$;

-- ─── add_circle_people ──────────────────────────────────────────────────────
-- Adds people to the caller's circle as drafts. Re-adding a removed person
-- brings them back as a draft (nudge history kept); people who are already
-- draft/pending/joined are left as they are. Never sends anything.
-- people: [{ "name": "Sam Rivera", "email": "sam@example.com" }, ...]
CREATE OR REPLACE FUNCTION public.add_circle_people(people jsonb)
RETURNS SETOF public.circle_invites
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  me        uuid := auth.uid();
  my_email  text;
  person    jsonb;
  p_name    text;
  p_email   text;
  active_ct integer;
  row_out   circle_invites;
BEGIN
  IF me IS NULL THEN
    RAISE EXCEPTION 'add_circle_people: not authenticated';
  END IF;
  IF jsonb_typeof(people) <> 'array' OR jsonb_array_length(people) = 0 THEN
    RAISE EXCEPTION 'add_circle_people: people must be a non-empty array';
  END IF;
  IF jsonb_array_length(people) > 50 THEN
    RAISE EXCEPTION 'add_circle_people: at most 50 people at a time';
  END IF;

  SELECT lower(email) INTO my_email FROM profiles WHERE id = me;

  SELECT count(*) INTO active_ct
  FROM circle_invites WHERE inviter_id = me AND status <> 'removed';
  IF active_ct + jsonb_array_length(people) > 200 THEN
    RAISE EXCEPTION 'add_circle_people: circle is limited to 200 people';
  END IF;

  FOR person IN SELECT * FROM jsonb_array_elements(people) LOOP
    p_email := lower(trim(person->>'email'));
    p_name  := left(nullif(trim(person->>'name'), ''), 120);
    CONTINUE WHEN p_email IS NULL
               OR p_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
               OR p_email = my_email;

    INSERT INTO circle_invites (inviter_id, invitee_name, invitee_email)
    VALUES (me, coalesce(p_name, p_email), p_email)
    ON CONFLICT (inviter_id, invitee_email) DO UPDATE
      SET invitee_name = coalesce(p_name, circle_invites.invitee_name),
          status       = CASE WHEN circle_invites.status = 'removed' THEN 'draft' ELSE circle_invites.status END,
          updated_at   = now()
    RETURNING * INTO row_out;
    RETURN NEXT row_out;
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION public.add_circle_people(jsonb) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.add_circle_people(jsonb) TO authenticated;

-- ─── remove_circle_invite ───────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.remove_circle_invite(invite_id uuid)
RETURNS public.circle_invites
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  result circle_invites;
BEGIN
  UPDATE circle_invites
     SET status = 'removed', updated_at = now()
   WHERE id = invite_id AND inviter_id = auth.uid() AND status <> 'removed'
  RETURNING * INTO result;
  IF result.id IS NULL THEN
    RAISE EXCEPTION 'remove_circle_invite: invite not found';
  END IF;
  RETURN result;
END;
$$;

REVOKE ALL ON FUNCTION public.remove_circle_invite(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.remove_circle_invite(uuid) TO authenticated;

-- ─── claim_circle_nudge (service role only) ─────────────────────────────────
-- Atomically checks the nudge limits and records the nudge. Returns the
-- updated row, or no row if the nudge isn't allowed. Called by the
-- circle-invites edge function right before it emails the reminder.
CREATE OR REPLACE FUNCTION public.claim_circle_nudge(p_invite_id uuid, p_inviter_id uuid)
RETURNS SETOF public.circle_invites
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE circle_invites
     SET nudge_count = nudge_count + 1,
         last_nudged_at = now(),
         updated_at = now()
   WHERE id = p_invite_id
     AND inviter_id = p_inviter_id
     AND status = 'pending'
     AND nudge_count < 3
     AND coalesce(last_nudged_at, invited_at, '-infinity'::timestamptz) <= now() - interval '24 hours'
  RETURNING *;
$$;

REVOKE ALL ON FUNCTION public.claim_circle_nudge(uuid, uuid) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_circle_nudge(uuid, uuid) TO service_role;

-- ─── get_circle_invite_preview (anyone holding the link) ────────────────────
-- Powers the "Accept invite" screen before the invitee has an account.
-- Accepts a 32-char invite token or an 8-char personal invite code.
CREATE OR REPLACE FUNCTION public.get_circle_invite_preview(p_token text)
RETURNS TABLE (
  kind          text,
  inviter_name  text,
  inviter_avatar_url text,
  invitee_name  text,
  invitee_email text,
  status        text
)
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
DECLARE
  t text := trim(coalesce(p_token, ''));
BEGIN
  IF t ~* '^[0-9a-f]{32}$' THEN
    RETURN QUERY
    SELECT 'token'::text, p.full_name, p.avatar_url, ci.invitee_name, ci.invitee_email, ci.status
    FROM circle_invites ci
    JOIN profiles p ON p.id = ci.inviter_id
    WHERE ci.token = lower(t) AND ci.status IN ('pending', 'joined');
  ELSIF upper(t) ~ '^[A-Z2-9]{8}$' THEN
    RETURN QUERY
    SELECT 'code'::text, p.full_name, p.avatar_url, NULL::text, NULL::text, 'pending'::text
    FROM profiles p
    WHERE p.invite_code = upper(t);
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.get_circle_invite_preview(text) FROM public;
GRANT EXECUTE ON FUNCTION public.get_circle_invite_preview(text) TO anon, authenticated;

-- ─── accept_circle_invite (existing users) ──────────────────────────────────
-- For someone who already has an account and taps an invite link. New users
-- are handled by handle_new_user() below. Connects inviter ↔ caller and marks
-- the invite joined. Returns the inviter's name.
CREATE OR REPLACE FUNCTION public.accept_circle_invite(p_token text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  me          uuid := auth.uid();
  t           text := trim(coalesce(p_token, ''));
  v_inviter   uuid;
  v_invite_id uuid;
  v_name      text;
BEGIN
  IF me IS NULL THEN
    RAISE EXCEPTION 'accept_circle_invite: not authenticated';
  END IF;

  IF t ~* '^[0-9a-f]{32}$' THEN
    SELECT id, inviter_id INTO v_invite_id, v_inviter
    FROM circle_invites
    WHERE token = lower(t) AND status = 'pending';
  ELSIF upper(t) ~ '^[A-Z2-9]{8}$' THEN
    SELECT id INTO v_inviter FROM profiles WHERE invite_code = upper(t);
  END IF;

  IF v_inviter IS NULL THEN
    RAISE EXCEPTION 'accept_circle_invite: invite not found or already used';
  END IF;
  IF v_inviter = me THEN
    RAISE EXCEPTION 'accept_circle_invite: this is your own invite';
  END IF;

  IF v_invite_id IS NOT NULL THEN
    UPDATE circle_invites
       SET status = 'joined', joined_user_id = me, joined_at = now(), updated_at = now()
     WHERE id = v_invite_id;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM connections
    WHERE (requester_id = v_inviter AND addressee_id = me)
       OR (requester_id = me AND addressee_id = v_inviter)
  ) THEN
    INSERT INTO connections (requester_id, addressee_id, status, vouched_at)
    VALUES (v_inviter, me, 'accepted', now());
  END IF;

  SELECT full_name INTO v_name FROM profiles WHERE id = v_inviter;
  RETURN v_name;
END;
$$;

REVOKE ALL ON FUNCTION public.accept_circle_invite(text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.accept_circle_invite(text) TO authenticated;

-- ─── handle_new_user(): also resolve circle invites ─────────────────────────
-- Same as 20260810_network_bootstrap.sql, plus:
--   • raw_user_meta_data.invite_token → resolves the inviter (when no
--     invited_by_code was given) and marks that invite joined.
--   • Any other PENDING invites addressed to the new user's email are marked
--     joined too, and each of those inviters is connected to the new user.
--     Referral points still go only to the primary inviter.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  invite_code_input  text;
  invite_token_input text;
  inviter_id         uuid;
  new_invite_code    text;
  inviter_new_bal    integer;
  other_inviter      uuid;
BEGIN
  invite_code_input  := upper(nullif(trim(new.raw_user_meta_data->>'invited_by_code'), ''));
  invite_token_input := lower(nullif(trim(new.raw_user_meta_data->>'invite_token'), ''));

  IF invite_code_input IS NOT NULL THEN
    SELECT id INTO inviter_id
    FROM public.profiles
    WHERE invite_code = invite_code_input
    LIMIT 1;
  END IF;

  IF inviter_id IS NULL AND invite_token_input IS NOT NULL THEN
    SELECT ci.inviter_id INTO inviter_id
    FROM public.circle_invites ci
    WHERE ci.token = invite_token_input AND ci.status = 'pending'
    LIMIT 1;
  END IF;

  -- Mint a unique invite code for the new profile.
  LOOP
    new_invite_code := public.generate_invite_code();
    BEGIN
      INSERT INTO public.profiles (id, email, full_name, invite_code, invited_by_id)
      VALUES (
        new.id,
        new.email,
        coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1)),
        new_invite_code,
        inviter_id
      );
      EXIT;
    EXCEPTION WHEN unique_violation THEN
      IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = new.id) THEN
        CONTINUE;
      ELSE
        RAISE;
      END IF;
    END;
  END LOOP;

  -- Mark the invite from the link joined (even if the invitee signed up with
  -- a different email than the one it was sent to).
  IF invite_token_input IS NOT NULL THEN
    UPDATE public.circle_invites
       SET status = 'joined', joined_user_id = new.id, joined_at = now(), updated_at = now()
     WHERE token = invite_token_input AND status = 'pending';
  END IF;

  -- Mark every other pending invite to this email joined and connect inviters.
  FOR other_inviter IN
    UPDATE public.circle_invites
       SET status = 'joined', joined_user_id = new.id, joined_at = now(), updated_at = now()
     WHERE invitee_email = lower(new.email) AND status = 'pending'
    RETURNING circle_invites.inviter_id
  LOOP
    IF other_inviter <> new.id AND other_inviter IS DISTINCT FROM inviter_id THEN
      INSERT INTO public.connections (requester_id, addressee_id, status, vouched_at)
      VALUES (other_inviter, new.id, 'accepted', now())
      ON CONFLICT (requester_id, addressee_id) DO NOTHING;
    END IF;
  END LOOP;

  -- Auto-connect primary inviter <-> invitee and credit points.
  IF inviter_id IS NOT NULL AND inviter_id <> new.id THEN
    INSERT INTO public.connections (requester_id, addressee_id, status, vouched_at)
    VALUES (inviter_id, new.id, 'accepted', now())
    ON CONFLICT (requester_id, addressee_id) DO NOTHING;

    SELECT konnect_points + 30 INTO inviter_new_bal
    FROM public.profiles WHERE id = inviter_id;

    UPDATE public.profiles
      SET konnect_points = inviter_new_bal
    WHERE id = inviter_id;

    INSERT INTO public.points_ledger (user_id, event_type, delta, balance_after, reference_id, description)
    VALUES (
      inviter_id,
      'referral_completion',
      30,
      inviter_new_bal,
      new.id,
      'Referral bonus — invited member joined MyKonnect'
    );
  END IF;

  RETURN new;
END;
$$;
