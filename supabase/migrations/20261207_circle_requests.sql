-- Migration: in-app Circle requests for people who already have an account.
--
-- Until now an invite to someone already on MyKonnect only arrived by email;
-- nothing showed up in their app unless they tapped the link. These functions
-- let the app list "X added you to their Circle of Trust" requests and answer
-- them in place.
--
-- A request is a PENDING circle_invite whose invitee_email is the caller's
-- confirmed sign-in email. The invitee can't read circle_invites directly
-- (RLS: inviters only), so everything goes through SECURITY DEFINER functions
-- that expose only what the card needs: never the token, the name the
-- inviter typed for them, or nudge history.
--
-- "Not now" is soft: it hides the request for the invitee without telling the
-- inviter (their invite simply stays "Invited"). If the inviter nudges again
-- later, the request reappears.

-- ─── Dismissals (server only) ────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.circle_request_dismissals (
  invite_id    uuid NOT NULL REFERENCES public.circle_invites(id) ON DELETE CASCADE,
  user_id      uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  dismissed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (invite_id, user_id)
);

ALTER TABLE public.circle_request_dismissals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.circle_request_dismissals FROM anon, authenticated;

-- ─── Helper: is this pending invite addressed to the caller? ────────────────
-- Matches the caller's CONFIRMED auth email, so nobody can claim invites by
-- typing someone else's address.

CREATE OR REPLACE FUNCTION public.circle_invite_is_for_me(p_invitee_email text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p_invitee_email IS NOT NULL AND EXISTS (
    SELECT 1 FROM auth.users u
    WHERE u.id = auth.uid()
      AND u.email_confirmed_at IS NOT NULL
      AND lower(u.email) = lower(p_invitee_email)
  );
$$;

REVOKE ALL ON FUNCTION public.circle_invite_is_for_me(text) FROM public, anon, authenticated;

-- ─── get_my_circle_requests ──────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.get_my_circle_requests()
RETURNS TABLE (
  invite_id          uuid,
  inviter_id         uuid,
  inviter_name       text,
  inviter_avatar_url text,
  inviter_headline   text,
  inviter_trust_tier text,
  requested_at       timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT ci.id,
         p.id,
         p.full_name,
         p.avatar_url,
         p.headline,
         p.trust_tier::text,
         greatest(ci.invited_at, ci.last_nudged_at)
  FROM circle_invites ci
  JOIN profiles p ON p.id = ci.inviter_id
  WHERE auth.uid() IS NOT NULL
    AND ci.status = 'pending'
    AND ci.inviter_id <> auth.uid()
    AND public.circle_invite_is_for_me(ci.invitee_email)
    AND coalesce(p.is_suspended, false) = false
    -- already connected: nothing to ask
    AND NOT EXISTS (
      SELECT 1 FROM connections c
      WHERE (c.requester_id = ci.inviter_id AND c.addressee_id = auth.uid())
         OR (c.requester_id = auth.uid() AND c.addressee_id = ci.inviter_id)
    )
    -- "Not now", unless they've been nudged since
    AND NOT EXISTS (
      SELECT 1 FROM circle_request_dismissals d
      WHERE d.invite_id = ci.id
        AND d.user_id = auth.uid()
        AND d.dismissed_at >= coalesce(ci.last_nudged_at, '-infinity'::timestamptz)
    )
  ORDER BY greatest(ci.invited_at, ci.last_nudged_at) DESC NULLS LAST;
$$;

REVOKE ALL ON FUNCTION public.get_my_circle_requests() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.get_my_circle_requests() TO authenticated;

-- ─── respond_circle_request ──────────────────────────────────────────────────
-- p_accept = true  → join the inviter's circle (same result as tapping the
--                    invite link: invite marked joined, connection created).
-- p_accept = false → "Not now": hidden for the caller only.
-- Returns the inviter's name.

CREATE OR REPLACE FUNCTION public.respond_circle_request(p_invite_id uuid, p_accept boolean)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  me        uuid := auth.uid();
  v_inviter uuid;
  v_email   text;
  v_name    text;
BEGIN
  IF me IS NULL THEN
    RAISE EXCEPTION 'respond_circle_request: not authenticated' USING ERRCODE = '42501';
  END IF;

  SELECT ci.inviter_id, ci.invitee_email INTO v_inviter, v_email
  FROM circle_invites ci
  WHERE ci.id = p_invite_id AND ci.status = 'pending'
  FOR UPDATE;

  -- Same error whether it doesn't exist or isn't yours, so ids can't be probed.
  IF v_inviter IS NULL OR v_inviter = me OR NOT public.circle_invite_is_for_me(v_email) THEN
    RAISE EXCEPTION 'respond_circle_request: request not found' USING ERRCODE = 'P0002';
  END IF;

  IF p_accept THEN
    UPDATE circle_invites
       SET status = 'joined', joined_user_id = me, joined_at = now(), updated_at = now()
     WHERE id = p_invite_id;

    IF NOT EXISTS (
      SELECT 1 FROM connections
      WHERE (requester_id = v_inviter AND addressee_id = me)
         OR (requester_id = me AND addressee_id = v_inviter)
    ) THEN
      INSERT INTO connections (requester_id, addressee_id, status, vouched_at)
      VALUES (v_inviter, me, 'accepted', now());
    END IF;
  ELSE
    INSERT INTO circle_request_dismissals (invite_id, user_id, dismissed_at)
    VALUES (p_invite_id, me, now())
    ON CONFLICT (invite_id, user_id) DO UPDATE SET dismissed_at = excluded.dismissed_at;
  END IF;

  SELECT full_name INTO v_name FROM profiles WHERE id = v_inviter;
  RETURN v_name;
END;
$$;

REVOKE ALL ON FUNCTION public.respond_circle_request(uuid, boolean) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.respond_circle_request(uuid, boolean) TO authenticated;
