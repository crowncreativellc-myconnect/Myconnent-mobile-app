-- Migration: hide private profile columns from other users.
--
-- RLS ("Authenticated users read profiles", USING true) lets every signed-in
-- user read every profile row, and the table grant let them read every
-- column, so anyone could pull all members' email addresses, push tokens,
-- invite codes, privacy settings and moderation flags through the API.
--
-- RLS can't restrict columns, so this switches the authenticated role to a
-- column-level SELECT grant on the public profile fields only. Users read
-- their OWN full row through get_my_profile(), and the two sides of an
-- approved match read each other's contact card through get_contact_cards().
-- SECURITY DEFINER functions, triggers and service-role edge functions are
-- unaffected. UPDATE privileges are unchanged (server-managed columns stay
-- protected by protect_profile_server_columns).

REVOKE SELECT ON public.profiles FROM anon;
REVOKE SELECT ON public.profiles FROM authenticated;

GRANT SELECT (
  id,
  full_name,
  avatar_url,
  headline,
  location,
  bio,
  skill_tags,
  trust_score,
  trust_tier,
  konnect_points,
  completion_rate,
  response_time_median_hours,
  total_completions,
  status,
  is_premium,
  joined_at,
  last_active_at,
  updated_at
) ON public.profiles TO authenticated;

-- ─── get_my_profile ─────────────────────────────────────────────────────────
-- The caller's own full profile row, including private columns.
CREATE OR REPLACE FUNCTION public.get_my_profile()
RETURNS SETOF public.profiles
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT * FROM profiles WHERE id = auth.uid();
$$;

REVOKE ALL ON FUNCTION public.get_my_profile() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.get_my_profile() TO authenticated;

-- ─── get_contact_cards ──────────────────────────────────────────────────────
-- Contact cards (including email) for both sides of a shout's connection,
-- only once BOTH have approved, and only to those two people.
CREATE OR REPLACE FUNCTION public.get_contact_cards(p_shout_id uuid)
RETURNS TABLE (
  id          uuid,
  full_name   text,
  email       text,
  headline    text,
  avatar_url  text,
  trust_tier  text,
  trust_score smallint
)
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT p.id, p.full_name, p.email, p.headline, p.avatar_url, p.trust_tier::text, p.trust_score
  FROM connection_approvals ca
  JOIN profiles p ON p.id IN (ca.requester_id, ca.matched_user_id)
  WHERE ca.shout_id = p_shout_id
    AND ca.both_approved
    AND auth.uid() IN (ca.requester_id, ca.matched_user_id);
$$;

REVOKE ALL ON FUNCTION public.get_contact_cards(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.get_contact_cards(uuid) TO authenticated;
