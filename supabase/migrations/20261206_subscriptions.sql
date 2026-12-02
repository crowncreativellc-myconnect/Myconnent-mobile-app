-- Migration: subscription state for RevenueCat (Premium / Corporate).
--
-- Only the server writes these columns: the revenuecat-webhook and
-- sync-subscription edge functions (service role), after reading the
-- customer's entitlements from RevenueCat's API. Users can't change them
-- (protect_profile_server_columns) and other users can't read them (profiles
-- SELECT is granted per column; these new columns are deliberately not
-- granted, so they're visible only through get_my_profile()).
--
-- is_premium stays as the public "Premium Member" badge and is kept in sync by
-- the edge functions (is_premium = subscription_tier <> 'free').

-- ─── Profile columns ─────────────────────────────────────────────────────────

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS subscription_tier text NOT NULL DEFAULT 'free',
  ADD COLUMN IF NOT EXISTS premium_expires_at timestamptz,
  ADD COLUMN IF NOT EXISTS subscription_product_id text,
  ADD COLUMN IF NOT EXISTS subscription_synced_at timestamptz;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'profiles_subscription_tier_check'
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_subscription_tier_check
      CHECK (subscription_tier IN ('free', 'premium', 'corporate'));
  END IF;
END $$;

-- Anyone already marked Premium by hand keeps it (no expiry).
UPDATE public.profiles
   SET subscription_tier = 'premium'
 WHERE is_premium AND subscription_tier = 'free';

-- ─── Protect the new columns from client edits ───────────────────────────────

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
    'premium_expires_at',
    'subscription_product_id',
    'subscription_synced_at',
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

-- ─── Billing event log (server only) ─────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.subscription_events (
  id           text PRIMARY KEY,               -- RevenueCat event id
  type         text NOT NULL,                  -- INITIAL_PURCHASE, RENEWAL, EXPIRATION, …
  app_user_id  text,
  user_id      uuid REFERENCES public.profiles(id) ON DELETE CASCADE,
  product_id   text,
  environment  text,                           -- PRODUCTION | SANDBOX
  event_at     timestamptz,
  payload      jsonb NOT NULL,
  received_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS subscription_events_user_idx
  ON public.subscription_events (user_id, received_at DESC);

-- RLS on with no policies: only the service role can read or write.
ALTER TABLE public.subscription_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.subscription_events FROM anon, authenticated;
