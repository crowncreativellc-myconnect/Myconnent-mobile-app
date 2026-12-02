// Registers this device's Expo push token with the signed-in account, and
// removes it on sign-out so the next person on this phone doesn't get the
// previous user's notifications.

import { Platform } from 'react-native';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { supabase } from './supabase';

let registeredToken: string | null = null;

export async function ensureAndroidChannel(): Promise<void> {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync('default', {
    name: 'MyKonnect',
    importance: Notifications.AndroidImportance.HIGH,
    vibrationPattern: [0, 250, 250, 250],
    lightColor: '#4F6EF7',
  });
}

/**
 * Asks for permission if needed, then saves the token for the current user.
 * Returns the token, or null (simulator, permission denied, or no project id).
 */
export async function registerPushToken(): Promise<string | null> {
  if (!Device.isDevice) return null;

  try {
    await ensureAndroidChannel();
    let { status } = await Notifications.getPermissionsAsync();
    if (status !== 'granted') {
      ({ status } = await Notifications.requestPermissionsAsync());
    }
    if (status !== 'granted') return null;

    const projectId =
      Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
    if (!projectId) return null;
    const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });

    const { error } = await supabase.rpc('register_push_token', {
      p_token: token,
      p_platform: Platform.OS === 'ios' || Platform.OS === 'android' ? Platform.OS : null,
    });
    if (error) {
      console.warn('[push] could not save token:', error.message);
      return null;
    }
    registeredToken = token;
    return token;
  } catch (err) {
    console.warn('[push] registration failed:', err instanceof Error ? err.message : err);
    return null;
  }
}

/** Call BEFORE signing out (needs the session to identify the owner). */
export async function unregisterPushToken(): Promise<void> {
  const token = registeredToken;
  registeredToken = null;
  if (!token) return;
  try {
    await supabase.rpc('unregister_push_token', { p_token: token });
  } catch {
    // Best effort: the server also drops tokens Expo reports as dead.
  }
}
