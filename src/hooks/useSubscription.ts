import { useCallback, useEffect, useState } from 'react';
import type { PurchasesOffering, PurchasesPackage } from 'react-native-purchases';
import { supabase } from '../lib/supabase';
import { effectiveTier, type SubscriptionTier } from '../lib/subscriptionTier';
import {
  getCurrentOffering,
  openManageSubscriptions,
  purchasePackage,
  restorePurchases,
  subscriptionsEnabled,
  type PurchaseResult,
} from '../lib/purchases';
import { useAuthStore } from '../store/authStore';
import type { UserProfile } from '../types';
import { useSession } from './useSession';

/**
 * Subscription state for the signed-in user.
 *
 * `tier` always comes from the server (profile.subscription_tier, written
 * only by the RevenueCat sync), never from the device. After a purchase or
 * restore we ask the server to re-sync, then reload the profile.
 */
export function useSubscription(options: { loadOffering?: boolean } = {}) {
  const { profile } = useSession();
  const setProfile = useAuthStore((st) => st.setProfile);
  const enabled = subscriptionsEnabled();

  const tier: SubscriptionTier = effectiveTier(profile?.subscription_tier, profile?.premium_expires_at);
  const isPaid = tier !== 'free';

  const shouldLoad = !!options.loadOffering && enabled;
  const [offering, setOffering] = useState<PurchasesOffering | null>(null);
  const [isLoadingOffering, setIsLoadingOffering] = useState(shouldLoad);
  const [offeringError, setOfferingError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  const fetchOffering = useCallback(async () => {
    try {
      const current = await getCurrentOffering();
      setOffering(current);
      setOfferingError(null);
    } catch (err) {
      setOfferingError(err instanceof Error ? err.message : 'Couldn\'t load plans.');
    } finally {
      setIsLoadingOffering(false);
    }
  }, []);

  // Initial load. State is only set once the request settles, and not at all
  // if the screen has gone away by then.
  useEffect(() => {
    if (!shouldLoad) return;
    let cancelled = false;
    getCurrentOffering()
      .then((current) => {
        if (!cancelled) setOffering(current);
      })
      .catch((err: unknown) => {
        if (!cancelled) setOfferingError(err instanceof Error ? err.message : 'Couldn\'t load plans.');
      })
      .finally(() => {
        if (!cancelled) setIsLoadingOffering(false);
      });
    return () => {
      cancelled = true;
    };
  }, [shouldLoad]);

  /** "Try again" on the upgrade screen. */
  const reloadOffering = useCallback(async () => {
    if (!enabled) return;
    setIsLoadingOffering(true);
    setOfferingError(null);
    await fetchOffering();
  }, [enabled, fetchOffering]);

  /** Server re-reads the plan from RevenueCat; then we reload the profile. */
  const syncFromServer = useCallback(async () => {
    const { error } = await supabase.functions.invoke('sync-subscription', { body: {} });
    if (error) console.warn('[subscription] sync failed:', error.message);
    // Reload our own profile directly (useAuth would re-run its session setup).
    const { data } = await supabase.rpc('get_my_profile').single();
    if (data) setProfile(data as UserProfile);
  }, [setProfile]);

  const purchase = useCallback(
    async (pkg: PurchasesPackage): Promise<PurchaseResult> => {
      setIsBusy(true);
      try {
        const result = await purchasePackage(pkg);
        if (result.status === 'success') await syncFromServer();
        return result;
      } finally {
        setIsBusy(false);
      }
    },
    [syncFromServer],
  );

  const restore = useCallback(async () => {
    setIsBusy(true);
    try {
      const result = await restorePurchases();
      if ('restored' in result && result.restored) await syncFromServer();
      return result;
    } finally {
      setIsBusy(false);
    }
  }, [syncFromServer]);

  return {
    /** False until the flag is on and a RevenueCat key is in the build. */
    enabled,
    tier,
    isPaid,
    expiresAt: profile?.premium_expires_at ?? null,
    offering,
    isLoadingOffering,
    offeringError,
    reloadOffering,
    isBusy,
    purchase,
    restore,
    manage: openManageSubscriptions,
  };
}
