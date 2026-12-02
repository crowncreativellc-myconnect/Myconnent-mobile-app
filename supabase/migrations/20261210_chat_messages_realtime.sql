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
