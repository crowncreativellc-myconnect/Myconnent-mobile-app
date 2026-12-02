// ─── Subscription plans ───────────────────────────────────────────────────────
// Prices are NOT set here. They come from App Store Connect via RevenueCat and
// are shown exactly as the store returns them (local currency, intro offers),
// so changing a price never needs an app update.
//
// Planned launch pricing (set in App Store Connect):
//   mykonnect_premium_monthly  $6.99 / month
//   mykonnect_premium_annual   $49.99 / year   (7-day free trial)
//   Founding-member intro offer for beta users: $3.99 / month, $29.99 / year
// ─────────────────────────────────────────────────────────────────────────────

import { isFeatureEnabled } from './featureFlags';

// RevenueCat entitlement ids live in src/lib/subscriptionTier.ts (ENTITLEMENT_TIERS).

/** App Store / Play product ids (must match App Store Connect and RevenueCat). */
export const PRODUCT_IDS = {
  premiumMonthly: 'mykonnect_premium_monthly',
  premiumAnnual: 'mykonnect_premium_annual',
} as const;

export const TIER_LABELS = {
  free: 'Free',
  premium: 'Premium',
  corporate: 'Corporate',
} as const;

export interface PlanBenefit {
  icon: string;
  title: string;
  detail: string;
}

/**
 * What Premium unlocks, shown on the upgrade screen. Each benefit is listed
 * only while the feature behind it is actually switched on, so the paywall
 * can never promise something the app doesn't do (App Review checks this).
 */
export function premiumBenefits(): PlanBenefit[] {
  const benefits: PlanBenefit[] = [];
  if (isFeatureEnabled('DEGREE_3_4_MATCHING')) {
    benefits.push({
      icon: '🕸️',
      title: 'Reach further',
      detail: 'Find help through friends of friends of friends: 3rd and 4th degree connections.',
    });
  }
  if (isFeatureEnabled('BROADCAST_LIMITS')) {
    benefits.push({
      icon: '📣',
      title: 'More shout-outs',
      detail: 'Send more shout-outs every month.',
    });
  }
  benefits.push({
    icon: '✦',
    title: 'Premium badge',
    detail: 'A Premium Member badge on your profile.',
  });
  benefits.push({
    icon: '💛',
    title: 'Support MyKonnect',
    detail: 'Help keep MyKonnect independent and ad-free.',
  });
  return benefits;
}
