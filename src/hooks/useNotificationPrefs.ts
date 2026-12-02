import { useCallback, useEffect, useState } from 'react';
import { AppState, Linking } from 'react-native';
import * as Notifications from 'expo-notifications';
import { db } from '../lib/supabase';
import { useAuthStore } from '../store/authStore';
import { registerPushToken } from '../lib/pushTokens';
import {
  resolveNotificationPrefs,
  type NotificationPrefKey,
  type NotificationPrefs,
} from '../lib/notificationPrefs';
import type { ApiResult, UserProfile } from '../types';

export type PushPermission = 'granted' | 'denied' | 'undetermined' | 'unknown';

/**
 * Settings → Notifications. Preferences live on the profile and are enforced
 * by the server; also reports whether the phone allows notifications at all.
 */
export function useNotificationPrefs() {
  const profile = useAuthStore((s) => s.profile);
  const prefs: NotificationPrefs = resolveNotificationPrefs(profile?.notification_prefs);
  const [permission, setPermission] = useState<PushPermission>('unknown');

  const checkPermission = useCallback(async () => {
    try {
      const { status } = await Notifications.getPermissionsAsync();
      setPermission(status === 'granted' ? 'granted' : status === 'denied' ? 'denied' : 'undetermined');
    } catch {
      setPermission('unknown');
    }
  }, []);

  useEffect(() => {
    void Notifications.getPermissionsAsync()
      .then(({ status }) =>
        setPermission(status === 'granted' ? 'granted' : status === 'denied' ? 'denied' : 'undetermined'),
      )
      .catch(() => setPermission('unknown'));
    // Re-check when returning from the phone's Settings app.
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void checkPermission();
    });
    return () => sub.remove();
  }, [checkPermission]);

  const update = useCallback(
    async (key: NotificationPrefKey, value: boolean): Promise<ApiResult<true>> => {
      // Read the latest profile at call time so quick successive toggles
      // don't overwrite each other.
      const current = useAuthStore.getState().profile;
      if (!current) return { data: null, error: { message: 'Not signed in' } };
      const next = { ...resolveNotificationPrefs(current.notification_prefs), [key]: value };
      useAuthStore.getState().setProfile({ ...current, notification_prefs: next } as UserProfile);

      const { error } = await db.profiles().update({ notification_prefs: next }).eq('id', current.id);
      if (error) {
        const latest = useAuthStore.getState().profile;
        if (latest) {
          const reverted = { ...resolveNotificationPrefs(latest.notification_prefs), [key]: !value };
          useAuthStore.getState().setProfile({ ...latest, notification_prefs: reverted } as UserProfile);
        }
        return { data: null, error: { message: error.message } };
      }
      return { data: true, error: null };
    },
    [],
  );

  /** "Turn on notifications": ask, or send them to the phone's Settings if they said no before. */
  const enablePush = useCallback(async () => {
    if (permission === 'denied') {
      await Linking.openSettings();
      return;
    }
    await registerPushToken();
    await checkPermission();
  }, [permission, checkPermission]);

  return { prefs, update, permission, enablePush };
}
