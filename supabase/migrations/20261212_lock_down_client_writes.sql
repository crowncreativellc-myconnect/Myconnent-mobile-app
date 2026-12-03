-- Migration: close the holes found by the 50-user simulation.
--
-- 1. Forced connections. Anyone could INSERT an 'accepted' connection with a
--    stranger (the policy only checked requester_id), and the addressee could
--    UPDATE a row to point at someone else. The app never writes this table
--    directly: connections are made by accept_circle_invite and
--    respond_circle_request, which check consent. Clients can now only DELETE
--    (remove someone from their circle).
--
-- 2. Notification spam. An author could PATCH their own shout's
--    matched_user_ids to every user and push-notify all of them. Matching is
--    now server-only: on insert the app may name one person (an "Ask <name>"),
--    nothing else; after insert it can edit the wording or cancel, but not
--    change who it's matched to, who accepted it, or mark it complete.
--
-- 3. Fake reviews. Anyone could review anyone on any shout. Now only the
--    poster and the helper of a completed shout can review, and only each
--    other.
--
-- 4. Stuck invites. Inviting someone already in your circle stayed "Invited"
--    forever (they're never shown a request for someone they're already
--    connected to). Such invites are now marked joined straight away, and
--    any open invite between two people is closed when they connect.

-- ─── 1. Connections: no client inserts or updates ────────────────────────────

DROP POLICY IF EXISTS "Users create connections" ON public.connections;
DROP POLICY IF EXISTS "Addressee can update status" ON public.connections;
REVOKE INSERT, UPDATE ON public.connections FROM anon, authenticated;

-- ─── 2. Shouts: matching is server-only ──────────────────────────────────────

CREATE OR REPLACE FUNCTION public.shouts_guard_client_writes()
RETURNS trigger
LANGUAGE plpgsql
-- SECURITY INVOKER on purpose: current_user is then the caller's role.
-- Server code (edge functions as service_role, SECURITY DEFINER functions
-- such as accept_shout / complete_shout_job) is not restricted.
SET search_path = public
AS $$
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.status         := 'active';
    NEW.accepted_by_id := NULL;
    NEW.completed_at   := NULL;
    NEW.cancelled_at   := NULL;
    IF NEW.is_direct THEN
      -- One named person (may already be empty if their privacy setting
      -- removed them: the app then says "not delivered").
      IF cardinality(coalesce(NEW.matched_user_ids, '{}')) > 1
         OR NEW.author_id = ANY (coalesce(NEW.matched_user_ids, '{}')) THEN
        RAISE EXCEPTION 'An ask goes to one other person.' USING ERRCODE = '42501';
      END IF;
      NEW.match_degree := NULL;
      NEW.trust_path   := NULL;
    ELSE
      -- Matches come from the server after posting (parse-shout).
      NEW.matched_user_ids := '{}';
      NEW.match_degree     := NULL;
      NEW.trust_path       := NULL;
    END IF;
    RETURN NEW;
  END IF;

  -- UPDATE by the author
  IF NEW.author_id        IS DISTINCT FROM OLD.author_id
     OR NEW.matched_user_ids IS DISTINCT FROM OLD.matched_user_ids
     OR NEW.is_direct        IS DISTINCT FROM OLD.is_direct
     OR NEW.accepted_by_id   IS DISTINCT FROM OLD.accepted_by_id
     OR NEW.match_degree     IS DISTINCT FROM OLD.match_degree
     OR NEW.trust_path       IS DISTINCT FROM OLD.trust_path
     OR NEW.completed_at     IS DISTINCT FROM OLD.completed_at
     OR NEW.created_at       IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'That change can only be made by MyKonnect.' USING ERRCODE = '42501';
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF NEW.status = 'cancelled' AND OLD.status IN ('active', 'accepted') THEN
      NEW.cancelled_at := coalesce(NEW.cancelled_at, now());
    ELSE
      RAISE EXCEPTION 'That change can only be made by MyKonnect.' USING ERRCODE = '42501';
    END IF;
  ELSIF NEW.cancelled_at IS DISTINCT FROM OLD.cancelled_at THEN
    RAISE EXCEPTION 'That change can only be made by MyKonnect.' USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS shouts_guard_client_writes ON public.shouts;
CREATE TRIGGER shouts_guard_client_writes
  BEFORE INSERT OR UPDATE ON public.shouts
  FOR EACH ROW EXECUTE FUNCTION public.shouts_guard_client_writes();

-- ─── 3. Reviews: only the two people on a completed job ──────────────────────

CREATE OR REPLACE FUNCTION public.can_review(p_shout_id uuid, p_reviewee uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT auth.uid() IS NOT NULL AND EXISTS (
    SELECT 1 FROM shouts s
    WHERE s.id = p_shout_id
      AND s.status = 'completed'
      AND s.accepted_by_id IS NOT NULL
      AND (   (s.author_id = auth.uid()      AND p_reviewee = s.accepted_by_id)
           OR (s.accepted_by_id = auth.uid() AND p_reviewee = s.author_id))
  );
$$;

REVOKE ALL ON FUNCTION public.can_review(uuid, uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.can_review(uuid, uuid) TO authenticated;

DROP POLICY IF EXISTS "Reviewer creates review" ON public.reviews;
CREATE POLICY "Job participants review each other"
  ON public.reviews FOR INSERT TO authenticated
  WITH CHECK (reviewer_id = auth.uid() AND public.can_review(shout_id, reviewee_id));

-- Reviews are final, and the verification / quality fields are server-set.
REVOKE INSERT, UPDATE, DELETE ON public.reviews FROM anon, authenticated;
GRANT INSERT (shout_id, reviewer_id, reviewee_id, rating, body) ON public.reviews TO authenticated;

-- ─── 4. Invites to people already in your circle ─────────────────────────────

-- Closed because the two were already connected (no "joined" push for these).
ALTER TABLE public.circle_invites
  ADD COLUMN IF NOT EXISTS closed_as_connected boolean NOT NULL DEFAULT false;

-- The confirmed account an invite's email belongs to, if any.
CREATE OR REPLACE FUNCTION public.user_id_for_email(p_email text)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT u.id FROM auth.users u
  WHERE p_email IS NOT NULL
    AND u.email_confirmed_at IS NOT NULL
    AND lower(u.email) = lower(p_email)
  LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public.user_id_for_email(text) FROM public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.circle_invites_close_if_connected()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid;
BEGIN
  IF NEW.status NOT IN ('draft', 'pending') THEN
    RETURN NEW;
  END IF;
  v_user := public.user_id_for_email(NEW.invitee_email);
  IF v_user IS NOT NULL AND EXISTS (
    SELECT 1 FROM connections c
    WHERE c.status = 'accepted'
      AND ((c.requester_id = NEW.inviter_id AND c.addressee_id = v_user)
        OR (c.requester_id = v_user AND c.addressee_id = NEW.inviter_id))
  ) THEN
    NEW.status              := 'joined';
    NEW.joined_user_id      := v_user;
    NEW.joined_at           := coalesce(NEW.joined_at, now());
    NEW.closed_as_connected := true;
  ELSE
    NEW.closed_as_connected := false;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS circle_invites_close_if_connected ON public.circle_invites;
CREATE TRIGGER circle_invites_close_if_connected
  BEFORE INSERT OR UPDATE ON public.circle_invites
  FOR EACH ROW EXECUTE FUNCTION public.circle_invites_close_if_connected();

-- When two people connect (whichever invite they used), close any other
-- open invite between them, in either direction.
CREATE OR REPLACE FUNCTION public.connections_close_open_invites()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.status <> 'accepted' THEN
    RETURN NULL;
  END IF;
  UPDATE circle_invites ci
     SET status = 'joined',
         joined_user_id = CASE WHEN ci.inviter_id = NEW.requester_id THEN NEW.addressee_id ELSE NEW.requester_id END,
         joined_at = coalesce(ci.joined_at, now()),
         closed_as_connected = true,
         updated_at = now()
   WHERE ci.status IN ('draft', 'pending')
     AND ((ci.inviter_id = NEW.requester_id AND public.user_id_for_email(ci.invitee_email) = NEW.addressee_id)
       OR (ci.inviter_id = NEW.addressee_id AND public.user_id_for_email(ci.invitee_email) = NEW.requester_id));
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS connections_close_open_invites ON public.connections;
CREATE TRIGGER connections_close_open_invites
  AFTER INSERT OR UPDATE OF status ON public.connections
  FOR EACH ROW EXECUTE FUNCTION public.connections_close_open_invites();

-- The "joined" push is for real joins only.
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
  IF NEW.status = 'joined' AND NOT NEW.closed_as_connected
     AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'joined') THEN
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

-- Close the ones already stuck (the BEFORE trigger does the work).
UPDATE public.circle_invites ci
   SET updated_at = now()
 WHERE ci.status IN ('draft', 'pending')
   AND EXISTS (
     SELECT 1 FROM public.connections c
     WHERE c.status = 'accepted'
       AND ((c.requester_id = ci.inviter_id AND c.addressee_id = public.user_id_for_email(ci.invitee_email))
         OR (c.addressee_id = ci.inviter_id AND c.requester_id = public.user_id_for_email(ci.invitee_email)))
   );
