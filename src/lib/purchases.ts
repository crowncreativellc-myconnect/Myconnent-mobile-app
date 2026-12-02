// ─── In-app purchases (RevenueCat) ────────────────────────────────────────────
// Thin wrapper around react-native-purchases. Every function is a safe no-op
// unless subscriptions are switched on, which needs BOTH:
//   1. FEATURE_FLAGS.PREMIUM_SUBSCRIPTIONS = true
//   2. EXPO_PUBLIC_REVENUECAT_IOS_KEY (and/or _ANDROID_KEY) set for the build
// so builds made before RevenueCat is set up never touch the SDK.
//
// The app never decides who is Premium. After a purchase or restore it asks
// the server (sync-subscription) to re-read the plan from RevenueCat, and the
// UI shows profile.subscription_tier.
// ─────────────────────────────────────────────────────────────────────────────

import { Linking, Platform } from 'react-native';
import Purchases, {
  LOG_LEVEL,
  PURCHASES_ERROR_CODE,
  type PurchasesError,
  type PurchasesOffering,
  type PurchasesPackage,
} from 'react-native-purchases';
import { isFeatureEnabled } from '../constants/featureFlags';

const API_KEY: string | undefined = Platform.select({
  ios: process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY,
  android: process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY,
  default: undefined,
});

export function subscriptionsEnabled(): boolean {
  return isFeatureEnabled('PREMIUM_SUBSCRIPTIONS') && !!API_KEY;
}

let isConfigured = false;
let currentUserId: string | null = null;

/**
 * Ties purchases to the signed-in MyKonnect account (its profile id), so a
 * subscription follows the account across devices and reinstalls. Call on
 * sign-in; safe to call repeatedly.
 */
export async function identifyPurchaser(userId: string): Promise<void> {
  if (!subscriptionsEnabled() || currentUserId === userId) return;
  try {
    if (!isConfigured) {
      if (__DEV__) void Purchases.setLogLevel(LOG_LEVEL.DEBUG);
      Purchases.configure({ apiKey: API_KEY!, appUserID: userId });
      isConfigured = true;
    } else {
      await Purchases.logIn(userId);
    }
    currentUserId = userId;
  } catch (err) {
    console.warn('[purchases] identify failed:', err instanceof Error ? err.message : err);
  }
}

/** Call on sign-out / account deletion so the next user starts clean. */
export async function resetPurchaser(): Promise<void> {
  if (!isConfigured || !currentUserId) return;
  currentUserId = null;
  try {
    await Purchases.logOut();
  } catch {
    // logOut throws if RevenueCat already considers the user anonymous.
  }
}

/** The offering marked "current" in RevenueCat (monthly + annual packages). */
export async function getCurrentOffering(): Promise<PurchasesOffering | null> {
  if (!isConfigured) return null;
  const offerings = await Purchases.getOfferings();
  return offerings.current;
}

export type PurchaseResult =
  | { status: 'success' }
  | { status: 'cancelled' }
  | { status: 'error'; message: string };

function toResult(err: unknown): PurchaseResult {
  const e = err as Partial<PurchasesError> | undefined;
  if (e?.userCancelled || e?.code === PURCHASES_ERROR_CODE.PURCHASE_CANCELLED_ERROR) {
    return { status: 'cancelled' };
  }
  if (e?.code === PURCHASES_ERROR_CODE.PAYMENT_PENDING_ERROR) {
    return {
      status: 'error',
      message: 'Your purchase is waiting for approval (for example, Ask to Buy). Premium will turn on once it goes through.',
    };
  }
  return { status: 'error', message: e?.message ?? 'The purchase didn\'t go through. You haven\'t been charged.' };
}

export async function purchasePackage(pkg: PurchasesPackage): Promise<PurchaseResult> {
  if (!isConfigured) return { status: 'error', message: 'Subscriptions aren\'t available yet.' };
  try {
    await Purchases.purchasePackage(pkg);
    return { status: 'success' };
  } catch (err) {
    return toResult(err);
  }
}

/** Restore Purchases (required by Apple). Resolves true if an entitlement is active. */
export async function restorePurchases(): Promise<{ restored: boolean } | { error: string }> {
  if (!isConfigured) return { error: 'Subscriptions aren\'t available yet.' };
  try {
    const info = await Purchases.restorePurchases();
    return { restored: Object.keys(info.entitlements.active).length > 0 };
  } catch (err) {
    return { error: err instanceof Error ? err.message : 'Couldn\'t restore purchases.' };
  }
}

/** Opens the store's own "manage / cancel subscription" page. */
export async function openManageSubscriptions(): Promise<void> {
  if (isConfigured && Platform.OS === 'ios') {
    try {
      await Purchases.showManageSubscriptions();
      return;
    } catch {
      // fall through to the web page
    }
  }
  const url =
    Platform.OS === 'android'
      ? 'https://play.google.com/store/account/subscriptions'
      : 'https://apps.apple.com/account/subscriptions';
  await Linking.openURL(url);
}
