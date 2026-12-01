// ─── Privacy & Trust settings ────────────────────────────────────────────────
// Option lists for Settings → Privacy & Trust. The same values are CHECK
// constraints on profiles and are enforced server-side in
// supabase/migrations/20261123_privacy_settings.sql — keep the two in sync.
// No React / Supabase imports so it can be unit-tested in plain Node.
// ─────────────────────────────────────────────────────────────────────────────

import type { ReviewVisibility, ShoutPermission, TrustScoreVisibility } from '../types';

export interface PrivacyOption<T extends string> {
  value: T;
  label: string;
  description: string;
}

export interface PrivacySettingDef<T extends string> {
  key: 'trust_score_visibility' | 'shout_permission' | 'review_visibility';
  title: string;
  subtitle: string;
  defaultValue: T;
  options: PrivacyOption<T>[];
}

export const TRUST_SCORE_SETTING: PrivacySettingDef<TrustScoreVisibility> = {
  key: 'trust_score_visibility',
  title: 'Who can see my trust score',
  subtitle: 'Your trust tier badge is always shown. This controls the number.',
  defaultValue: 'everyone',
  options: [
    { value: 'everyone', label: 'Everyone', description: 'Anyone on MyKonnect.' },
    { value: 'network', label: 'My network', description: 'Your circle and the people they’re connected to.' },
    { value: 'circle', label: 'My circle only', description: 'Only people you’re directly connected to.' },
    { value: 'only_me', label: 'Only me', description: 'Nobody else sees your score.' },
  ],
};

export const SHOUT_SETTING: PrivacySettingDef<ShoutPermission> = {
  key: 'shout_permission',
  title: 'Who can shout-out to me',
  subtitle: 'Who MyKonnect can match you with when they ask for help.',
  defaultValue: 'anyone',
  options: [
    { value: 'anyone', label: 'Anyone in my extended network', description: 'Up to as many connections away as their plan allows.' },
    { value: 'network', label: 'My network', description: 'Your circle, the people they’re connected to, and people who share contacts with you.' },
    { value: 'circle', label: 'My circle only', description: 'Only people you’re directly connected to.' },
    { value: 'nobody', label: 'Nobody (pause)', description: 'Stop receiving shout-outs for now. You can still send your own.' },
  ],
};

export const REVIEW_SETTING: PrivacySettingDef<ReviewVisibility> = {
  key: 'review_visibility',
  title: 'Review visibility',
  subtitle: 'Who can read the reviews people leave you.',
  defaultValue: 'score_only',
  options: [
    { value: 'everyone', label: 'Everyone', description: 'Anyone can read your written reviews.' },
    { value: 'circle', label: 'My circle', description: 'Your circle can read them. Everyone else sees your average rating only.' },
    { value: 'score_only', label: 'Rating only', description: 'Others see your average rating and count, never the written reviews.' },
    { value: 'only_me', label: 'Only me', description: 'Nobody else sees your reviews or rating.' },
  ],
};

export const PRIVACY_SETTINGS = [TRUST_SCORE_SETTING, SHOUT_SETTING, REVIEW_SETTING] as const;

export const CONTACT_DISCOVERY_DEFAULT = true;

export function optionFor<T extends string>(def: PrivacySettingDef<T>, value: T | null | undefined): PrivacyOption<T> {
  return def.options.find((o) => o.value === value) ?? def.options.find((o) => o.value === def.defaultValue)!;
}

export function isValidOption<T extends string>(def: PrivacySettingDef<T>, value: string): value is T {
  return def.options.some((o) => o.value === value);
}
