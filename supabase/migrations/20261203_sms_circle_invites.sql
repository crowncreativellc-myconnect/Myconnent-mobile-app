-- Migration: Circle invites by text message.
--
-- People can now be added with a mobile number instead of (or as well as) an
-- email. Texts are sent from the inviter's own phone via the iOS/Android
-- Messages composer, so the server never sends SMS; it only records that an
-- invite was texted (mark_circle_invites_texted) so it shows as "Invited" and
-- respects the same nudge limits as email.
--
-- Acceptance is unchanged: accept_circle_invite / handle_new_user resolve the
-- per-invite token regardless of email or phone.

-- ─── Columns ────────────────────────────────────────────────────────────────
ALTER TABLE public.circle_invites
  ALTER COLUMN invitee_email DROP NOT NULL;

ALTER TABLE public.circle_invites
  ADD COLUMN IF NOT EXISTS invitee_phone text
    CHECK (invitee_phone ~ '^\+?[0-9]{7,15}$'),
  ADD COLUMN IF NOT EXISTS channel text NOT NULL DEFAULT 'email'
    CHECK (channel IN ('email', 'sms'));

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'circle_invites_has_contact') THEN
    ALTER TABLE public.circle_invites
      ADD CONSTRAINT circle_invites_has_contact
      CHECK (invitee_email IS NOT NULL OR invitee_phone IS NOT NULL);
  END IF;
END $$;

-- One row per person per inviter, by phone as well as by email.
CREATE UNIQUE INDEX IF NOT EXISTS circle_invites_unique_phone
  ON public.circle_invites (inviter_id, invitee_phone)
  WHERE invitee_phone IS NOT NULL;

-- ─── add_circle_people ──────────────────────────────────────────────────────
-- people: [{ "name": "Sam Rivera", "email": "sam@example.com", "phone": "+15551234567" }, ...]
-- Each person needs a valid email or phone (or both). An existing row for the
-- same email OR phone is updated (and brought back as a draft if removed)
-- instead of creating a duplicate. Never sends anything.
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
  p_phone   text;
  active_ct integer;
  existing  uuid;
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
    IF p_email IS NOT NULL AND (p_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' OR p_email = my_email) THEN
      p_email := NULL;
    END IF;

    -- Keep a leading + and digits only.
    p_phone := trim(coalesce(person->>'phone', ''));
    p_phone := nullif(
      CASE WHEN left(p_phone, 1) = '+' THEN '+' ELSE '' END || regexp_replace(p_phone, '[^0-9]', '', 'g'),
      ''
    );
    IF p_phone = '+' THEN p_phone := NULL; END IF;
    IF p_phone IS NOT NULL AND p_phone !~ '^\+?[0-9]{7,15}$' THEN
      p_phone := NULL;
    END IF;

    CONTINUE WHEN p_email IS NULL AND p_phone IS NULL;

    p_name := left(nullif(trim(person->>'name'), ''), 120);

    SELECT id INTO existing
    FROM circle_invites
    WHERE inviter_id = me
      AND ((p_email IS NOT NULL AND invitee_email = p_email)
        OR (p_phone IS NOT NULL AND invitee_phone = p_phone))
    ORDER BY (status <> 'removed') DESC, created_at
    LIMIT 1;

    IF existing IS NULL THEN
      INSERT INTO circle_invites (inviter_id, invitee_name, invitee_email, invitee_phone, channel)
      VALUES (me, coalesce(p_name, p_email, p_phone), p_email, p_phone,
              CASE WHEN p_email IS NULL THEN 'sms' ELSE 'email' END)
      RETURNING * INTO row_out;
    ELSE
      UPDATE circle_invites
         SET invitee_name  = coalesce(p_name, invitee_name),
             -- Fill in a missing email/phone; never overwrite one already set
             -- (it may be unique on another row).
             invitee_email = coalesce(invitee_email, p_email),
             invitee_phone = coalesce(invitee_phone, p_phone),
             status        = CASE WHEN status = 'removed' THEN 'draft' ELSE status END,
             updated_at    = now()
       WHERE id = existing
      RETURNING * INTO row_out;
    END IF;

    RETURN NEXT row_out;
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION public.add_circle_people(jsonb) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.add_circle_people(jsonb) TO authenticated;

-- ─── mark_circle_invites_texted ─────────────────────────────────────────────
-- Called after the inviter sends texts from their own phone.
--   draft   → pending (first invite), channel = 'sms'
--   pending → records a nudge, with the same limits as email nudges
--             (max 3, 24h after the invite and after the previous nudge)
-- Rows that don't qualify are skipped. Returns the updated rows.
CREATE OR REPLACE FUNCTION public.mark_circle_invites_texted(invite_ids uuid[])
RETURNS SETOF public.circle_invites
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  me uuid := auth.uid();
BEGIN
  IF me IS NULL THEN
    RAISE EXCEPTION 'mark_circle_invites_texted: not authenticated';
  END IF;
  IF invite_ids IS NULL OR cardinality(invite_ids) = 0 OR cardinality(invite_ids) > 50 THEN
    RAISE EXCEPTION 'mark_circle_invites_texted: pass 1–50 invite ids';
  END IF;

  RETURN QUERY
  UPDATE circle_invites
     SET status     = 'pending',
         channel    = 'sms',
         invited_at = now(),
         updated_at = now()
   WHERE id = ANY (invite_ids)
     AND inviter_id = me
     AND invitee_phone IS NOT NULL
     AND status = 'draft'
  RETURNING *;

  RETURN QUERY
  UPDATE circle_invites
     SET nudge_count    = nudge_count + 1,
         last_nudged_at = now(),
         updated_at     = now()
   WHERE id = ANY (invite_ids)
     AND inviter_id = me
     AND invitee_phone IS NOT NULL
     AND status = 'pending'
     AND channel = 'sms'
     AND invited_at < now() - interval '24 hours'
     AND nudge_count < 3
     AND (last_nudged_at IS NULL OR last_nudged_at < now() - interval '24 hours')
  RETURNING *;
END;
$$;

REVOKE ALL ON FUNCTION public.mark_circle_invites_texted(uuid[]) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.mark_circle_invites_texted(uuid[]) TO authenticated;
