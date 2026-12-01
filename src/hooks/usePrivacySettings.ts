import { useCallback, useState } from 'react';
import { db, supabase } from '../lib/supabase';
import { useAuthStore } from '../store/authStore';
import {
  CONTACT_DISCOVERY_DEFAULT,
  REVIEW_SETTING,
  SHOUT_SETTING,
  TRUST_SCORE_SETTING,
} from '../lib/privacySettings';
import type { ApiResult, ReviewVisibility, ShoutPermission, TrustScoreVisibility, UserProfile } from '../types';

export interface PrivacyValues {
  trust_score_visibility: TrustScoreVisibility;
  shout_permission: ShoutPermission;
  review_visibility: ReviewVisibility;
  contact_discovery: boolean;
}

/**
 * Reads the signed-in user's Privacy & Trust settings from their profile and
 * saves changes straight to the database (where they're enforced). Updates
 * the local profile optimistically and rolls back if the save fails.
 */
export function usePrivacySettings() {
  const profile = useAuthStore((s) => s.profile);
  const setProfile = useAuthStore((s) => s.setProfile);
  const [savingKey, setSavingKey] = useState<keyof PrivacyValues | null>(null);

  const values: PrivacyValues = {
    trust_score_visibility: profile?.trust_score_visibility ?? TRUST_SCORE_SETTING.defaultValue,
    shout_permission: profile?.shout_permission ?? SHOUT_SETTING.defaultValue,
    review_visibility: profile?.review_visibility ?? REVIEW_SETTING.defaultValue,
    contact_discovery: profile?.contact_discovery ?? CONTACT_DISCOVERY_DEFAULT,
  };

  const update = useCallback(
    async <K extends keyof PrivacyValues>(key: K, value: PrivacyValues[K]): Promise<ApiResult<true>> => {
      if (!profile) return { data: null, error: { message: 'Not signed in' } };
      const previous = profile;
      setSavingKey(key);
      setProfile({ ...profile, [key]: value } as UserProfile);
      const { error } = await db.profiles().update({ [key]: value }).eq('id', profile.id);
      setSavingKey(null);
      if (error) {
        setProfile(previous);
        return { data: null, error: { message: error.message } };
      }
      return { data: true, error: null };
    },
    [profile, setProfile],
  );

  /** Deletes the hashed contacts this user uploaded during onboarding. */
  const deleteUploadedContacts = useCallback(async (): Promise<ApiResult<true>> => {
    if (!profile) return { data: null, error: { message: 'Not signed in' } };
    const { error } = await supabase.from('hashed_contacts').delete().eq('user_id', profile.id);
    if (error) return { data: null, error: { message: error.message } };
    return { data: true, error: null };
  }, [profile]);

  return { values, update, savingKey, deleteUploadedContacts };
}
