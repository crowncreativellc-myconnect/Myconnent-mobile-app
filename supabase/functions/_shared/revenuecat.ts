// Server-side RevenueCat sync, shared by revenuecat-webhook and
// sync-subscription.
//
// We never trust a webhook body (or the app) to say what someone is entitled
// to. Instead we ask RevenueCat's REST API for the customer's current
// entitlements and write that to the profile. That makes every sync
// idempotent and immune to webhooks arriving late or out of order.
//
// Env: REVENUECAT_SECRET_API_KEY (RevenueCat → Project settings → API keys →
// secret key, starts with "sk_").

import {
  FREE_STATE,
  subscriptionStateFromEntitlements,
  type RcEntitlement,
  type SubscriptionState,
} from './subscriptionTier.ts';

const RC_API = 'https://api.revenuecat.com/v1';

/** Just what we need from a service-role Supabase client. */
// deno-lint-ignore no-explicit-any
type AdminClient = any;

export class RevenueCatNotConfigured extends Error {
  constructor() {
    super('REVENUECAT_SECRET_API_KEY is not set');
  }
}

export async function fetchSubscriptionState(appUserId: string): Promise<SubscriptionState> {
  const key = Deno.env.get('REVENUECAT_SECRET_API_KEY');
  if (!key) throw new RevenueCatNotConfigured();

  const res = await fetch(`${RC_API}/subscribers/${encodeURIComponent(appUserId)}`, {
    headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' },
  });
  if (res.status === 404) return FREE_STATE;
  if (!res.ok) throw new Error(`RevenueCat API ${res.status}`);

  const body = (await res.json()) as {
    subscriber?: { entitlements?: Record<string, RcEntitlement> };
  };
  return subscriptionStateFromEntitlements(body.subscriber?.entitlements);
}

/**
 * Refreshes one user's plan from RevenueCat and saves it to their profile.
 * Runs with the service role, which the protect_profile_server_columns
 * trigger allows. Returns null if there is no such profile.
 */
export async function syncUserSubscription(
  admin: AdminClient,
  userId: string,
): Promise<SubscriptionState | null> {
  const state = await fetchSubscriptionState(userId);

  const { data, error } = await admin
    .from('profiles')
    .update({
      subscription_tier: state.tier,
      is_premium: state.tier !== 'free',
      premium_expires_at: state.expiresAt,
      subscription_product_id: state.productId,
      subscription_synced_at: new Date().toISOString(),
    })
    .eq('id', userId)
    .select('id');

  if (error) throw new Error(`profile update failed: ${error.message}`);
  if (!data || data.length === 0) return null;
  return state;
}
