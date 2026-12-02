// Pure subscription logic shared by the edge functions (Deno) and the app
// (imported by relative path from src/). It must stay dependency-free: no
// imports, no Deno or React Native APIs.
//
// RevenueCat setup this matches:
//   Entitlements: "premium", "corporate"
//   Products:     mykonnect_premium_monthly ($6.99), mykonnect_premium_annual ($49.99)
//                 → both attached to the "premium" entitlement
//   Offering:     "default" (current) with the monthly + annual packages

export type SubscriptionTier = 'free' | 'premium' | 'corporate';

/** RevenueCat entitlement id → MyKonnect tier. */
export const ENTITLEMENT_TIERS: Readonly<Record<string, SubscriptionTier>> = {
  premium: 'premium',
  corporate: 'corporate',
};

const TIER_RANK: Record<SubscriptionTier, number> = { free: 0, premium: 1, corporate: 2 };

/** One entitlement as returned by RevenueCat's GET /v1/subscribers/{id}. */
export interface RcEntitlement {
  /** ISO date; null means it never expires (lifetime / promotional). */
  expires_date: string | null;
  product_identifier?: string | null;
}

export interface SubscriptionState {
  tier: SubscriptionTier;
  /** When the paid tier ends unless renewed. null for free or non-expiring. */
  expiresAt: string | null;
  productId: string | null;
}

export const FREE_STATE: SubscriptionState = { tier: 'free', expiresAt: null, productId: null };

function isFuture(iso: string | null, now: Date): boolean {
  if (iso === null) return true;
  const t = Date.parse(iso);
  return Number.isFinite(t) && t > now.getTime();
}

/**
 * The tier a RevenueCat customer is entitled to right now: the highest-ranked
 * entitlement that hasn't expired. Unknown entitlement ids are ignored.
 */
export function subscriptionStateFromEntitlements(
  entitlements: Record<string, RcEntitlement> | null | undefined,
  now: Date = new Date(),
): SubscriptionState {
  let best: SubscriptionState = FREE_STATE;
  for (const [id, ent] of Object.entries(entitlements ?? {})) {
    const tier = ENTITLEMENT_TIERS[id];
    if (!tier || !ent || !isFuture(ent.expires_date ?? null, now)) continue;
    if (TIER_RANK[tier] > TIER_RANK[best.tier]) {
      best = { tier, expiresAt: ent.expires_date ?? null, productId: ent.product_identifier ?? null };
    }
  }
  return best;
}

/**
 * The tier to actually honour, given what's stored on the profile. A paid tier
 * whose expiry has passed counts as free even if the "expired" webhook hasn't
 * arrived yet, so a missed webhook can never give away Premium for good.
 */
export function effectiveTier(
  tier: string | null | undefined,
  expiresAt: string | null | undefined,
  now: Date = new Date(),
): SubscriptionTier {
  if (tier !== 'premium' && tier !== 'corporate') return 'free';
  if (expiresAt && !isFuture(expiresAt, now)) return 'free';
  return tier;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The parts of a RevenueCat webhook event we use. */
export interface RcWebhookEvent {
  id?: string;
  type?: string;
  app_user_id?: string | null;
  original_app_user_id?: string | null;
  aliases?: string[] | null;
  transferred_from?: string[] | null;
  transferred_to?: string[] | null;
  product_id?: string | null;
  environment?: string | null;
  event_timestamp_ms?: number | null;
}

/**
 * MyKonnect user ids (profile UUIDs) whose subscription an event may have
 * changed. Includes both sides of a TRANSFER. RevenueCat anonymous ids
 * ("$RCAnonymousID:…") are dropped, since they aren't accounts.
 */
export function affectedUserIds(event: RcWebhookEvent): string[] {
  const candidates = [
    event.app_user_id,
    event.original_app_user_id,
    ...(event.aliases ?? []),
    ...(event.transferred_from ?? []),
    ...(event.transferred_to ?? []),
  ];
  const ids = new Set<string>();
  for (const c of candidates) {
    if (typeof c === 'string' && UUID_RE.test(c)) ids.add(c.toLowerCase());
  }
  return [...ids];
}

/**
 * Constant-time check of the webhook Authorization header against the secret
 * configured in RevenueCat. Accepts the raw secret or "Bearer <secret>".
 * Fails closed when no secret is configured.
 */
export function isAuthorizedWebhook(header: string | null | undefined, secret: string | null | undefined): boolean {
  if (!secret || !header) return false;
  const value = header.startsWith('Bearer ') ? header.slice(7) : header;
  if (value.length !== secret.length) return false;
  let diff = 0;
  for (let i = 0; i < value.length; i++) diff |= value.charCodeAt(i) ^ secret.charCodeAt(i);
  return diff === 0;
}
