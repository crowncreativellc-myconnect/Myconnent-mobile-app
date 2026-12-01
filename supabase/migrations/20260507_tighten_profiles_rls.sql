-- Migration: tighten profiles RLS so the anon (public) key can no longer
-- read user rows. Before this change, `select using (true)` made every
-- profile column — including email — readable by anyone holding the
-- public anon key (which ships inside the mobile app and is therefore
-- effectively public). This closes the directory-scrape vector while
-- leaving inter-user visibility intact for authenticated sessions.
--
-- NOTE: this was applied directly to the remote database on 2026-05-07 and
-- recovered into the repo from supabase_migrations.schema_migrations.

-- 1. Drop the wide-open read policy.
DROP POLICY IF EXISTS "Profiles are publicly readable" ON profiles;

-- 2. Replace it with an authenticated-only read policy. Logged-in users
--    can still see every profile (needed for shouts, chat, matching,
--    invites, etc.), but the anon role cannot read profiles at all.
CREATE POLICY "Authenticated users read profiles"
  ON profiles FOR SELECT
  TO authenticated
  USING (true);

-- 3. Belt-and-suspenders: revoke the table grant from anon so even a
--    misconfigured policy in the future cannot expose rows to the
--    public key.
REVOKE SELECT ON profiles FROM anon;
