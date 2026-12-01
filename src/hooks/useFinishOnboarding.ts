import { useCallback } from 'react';
import { router } from 'expo-router';
import { useAuth } from './useAuth';
import { markCircleOnboarded } from './useCircle';
import { useCircleStore } from '../store/circleStore';

/**
 * Whether we're in the first-run flow (vs. adding people later from Home),
 * and how to leave it: mark onboarding done, optionally show the
 * "Your circle is started" banner, and go Home.
 */
export function useFinishOnboarding() {
  const { profile, refreshProfile } = useAuth();
  const setShowStartedBanner = useCircleStore((s) => s.setShowStartedBanner);
  const setSelection = useCircleStore((s) => s.setSelection);
  const setIdsToSend = useCircleStore((s) => s.setIdsToSend);
  const isFirstRun = profile ? !profile.contacts_onboarded : false;

  const finish = useCallback(
    async ({ circleStarted }: { circleStarted: boolean }) => {
      if (profile && !profile.contacts_onboarded) {
        await markCircleOnboarded(profile.id);
        await refreshProfile();
      }
      setSelection([]);
      setIdsToSend([]);
      if (circleStarted) setShowStartedBanner(true);
      if (router.canDismiss()) router.dismissAll();
      router.replace('/(app)');
    },
    [profile, refreshProfile, setSelection, setIdsToSend, setShowStartedBanner],
  );

  return { isFirstRun, finish };
}
