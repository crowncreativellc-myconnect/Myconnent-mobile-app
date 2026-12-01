-- Migration: stop users from editing server-managed profile columns.
--
-- The RLS policy "Users can update own profile" (USING auth.uid() = id)
-- allows a signed-in user to change ANY column on their own row through the
-- public API, including is_premium, trust_score, konnect_points and
-- is_suspended. That would let anyone grant themselves Premium, inflate
-- their trust score, or lift their own suspension.
--
-- RLS can't restrict columns, so a BEFORE UPDATE trigger rejects changes to
-- the protected columns when the statement runs as the API roles
-- (authenticated / anon). Server-side writers are unaffected:
--   * SECURITY DEFINER functions (award_completion_points,
--     increment_violation_count, handle_new_user, ...) run as their owner
--   * Edge functions using the service-role key run as service_role
--
-- Columns are compared via to_jsonb so a name in the list that doesn't exist
-- on this database is simply ignored rather than breaking the trigger.

CREATE OR REPLACE FUNCTION public.protect_profile_server_columns()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  protected text[] := ARRAY[
    'id',
    'email',
    'is_premium',
    'subscription_tier',
    'trust_score',
    'trust_tier',
    'konnect_points',
    'completion_rate',
    'response_time_median_hours',
    'total_completions',
    'status',
    'is_suspended',
    'violation_count',
    'joined_at',
    'invite_code',
    'invited_by_id'
  ];
  col text;
  old_row jsonb;
  new_row jsonb;
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;

  old_row := to_jsonb(OLD);
  new_row := to_jsonb(NEW);

  FOREACH col IN ARRAY protected LOOP
    IF (old_row -> col) IS DISTINCT FROM (new_row -> col) THEN
      RAISE EXCEPTION 'The "%" field can only be changed by MyKonnect.', col
        USING ERRCODE = '42501'; -- insufficient_privilege
    END IF;
  END LOOP;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS protect_profile_server_columns ON public.profiles;
CREATE TRIGGER protect_profile_server_columns
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_profile_server_columns();
