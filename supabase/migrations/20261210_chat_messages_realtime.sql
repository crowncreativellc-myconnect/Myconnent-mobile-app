-- Migration: live chat.
--
-- chat_messages was never added to the supabase_realtime publication, so the
-- chat screen's postgres_changes subscription (and the unread-messages dot)
-- never received anything: new messages only appeared after reopening the
-- chat. Realtime applies the table's RLS, so each person only receives
-- messages from chats they're a participant in.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (
       SELECT 1 FROM pg_publication_tables
       WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'chat_messages'
     ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.chat_messages;
  END IF;
END;
$$;

-- ─── "Ask <name>" on a profile ───────────────────────────────────────────────
-- Whether the signed-in user may send a shout-out directly to p_user, per
-- p_user's "Who can shout-out to me" setting. Only answers for the caller
-- (can_shout_to itself stays server-only). The shouts privacy trigger
-- enforces the same rule when the shout is saved.
CREATE OR REPLACE FUNCTION public.can_ask(p_user uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT auth.uid() IS NOT NULL AND public.can_shout_to(auth.uid(), p_user);
$$;

REVOKE ALL ON FUNCTION public.can_ask(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.can_ask(uuid) TO authenticated;
