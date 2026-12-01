-- Migration: make account deletion work end to end.
--
-- Deleting a user from auth.users cascades to public.profiles, and from there
-- to almost everything else. Two FKs had no ON DELETE action and would block
-- that cascade with a foreign-key violation:
--   * shouts.accepted_by_id       (helper who accepted someone else's shout)
--   * moderation_queue.reviewed_by (moderator who reviewed an item)
-- Both are references to *another* user's record, so we null them out rather
-- than delete the row.
--
-- Also adds a DELETE policy on connections so either side can remove a
-- connection from the Connection detail screen.

DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT con.conname, rel.relname, att.attname
    FROM pg_constraint con
    JOIN pg_class rel       ON rel.oid = con.conrelid
    JOIN pg_namespace nsp   ON nsp.oid = rel.relnamespace
    JOIN pg_attribute att   ON att.attrelid = con.conrelid AND att.attnum = ANY (con.conkey)
    WHERE con.contype = 'f'
      AND nsp.nspname = 'public'
      AND con.confrelid = 'public.profiles'::regclass
      AND con.confdeltype = 'a'            -- NO ACTION
      AND (rel.relname, att.attname) IN (('shouts', 'accepted_by_id'), ('moderation_queue', 'reviewed_by'))
  LOOP
    EXECUTE format('ALTER TABLE public.%I DROP CONSTRAINT %I', r.relname, r.conname);
    EXECUTE format(
      'ALTER TABLE public.%I ADD CONSTRAINT %I FOREIGN KEY (%I) REFERENCES public.profiles(id) ON DELETE SET NULL',
      r.relname, r.conname, r.attname
    );
  END LOOP;
END $$;

DROP POLICY IF EXISTS "Either side can remove a connection" ON public.connections;
CREATE POLICY "Either side can remove a connection"
  ON public.connections FOR DELETE
  TO authenticated
  USING (auth.uid() = requester_id OR auth.uid() = addressee_id);
