import React, { useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, Switch, Alert, Modal, Pressable, ActivityIndicator } from 'react-native';
import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import * as Linking from 'expo-linking';
import Constants from 'expo-constants';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Card } from '../../src/components/Card';
import { Avatar } from '../../src/components/Avatar';
import { useSession } from '../../src/hooks/useSession';
import { useAuth } from '../../src/hooks/useAuth';
import { useTheme } from '../../src/hooks/useTheme';
import { supabase } from '../../src/lib/supabase';
import type { ThemeColors } from '../../src/theme';
import { TextLink } from '../../src/components/TextLink';
import { usePrivacySettings } from '../../src/hooks/usePrivacySettings';
import { LINKS } from '../../src/lib/links';
import { useSubscription } from '../../src/hooks/useSubscription';
import { TIER_LABELS } from '../../src/constants/plans';
import { useNotificationPrefs } from '../../src/hooks/useNotificationPrefs';
import { NOTIFICATION_PREF_ROWS } from '../../src/lib/notificationPrefs';
import {
  REVIEW_SETTING,
  SHOUT_SETTING,
  TRUST_SCORE_SETTING,
  optionFor,
  type PrivacySettingDef,
} from '../../src/lib/privacySettings';

interface SettingRowProps {
  label: string;
  value?: string;
  onPress?: () => void;
  rightElement?: React.ReactNode;
  destructive?: boolean;
  colors: ThemeColors;
}

function SectionLabel({ title, colors }: { title: string; colors: ThemeColors }) {
  return (
    <Text style={{ color: colors.textMuted, fontSize: 11, fontFamily: 'Inter-SemiBold', textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: 8 }}>
      {title}
    </Text>
  );
}

function SettingRow({ label, value, onPress, rightElement, destructive, colors }: SettingRowProps) {
  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={!onPress && !rightElement}
      activeOpacity={onPress ? 0.65 : 1}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: 14,
        borderBottomWidth: 1,
        borderBottomColor: colors.border,
      }}
    >
      <Text style={{ flex: 1, fontSize: 16, color: destructive ? '#EF4444' : colors.textPrimary, marginRight: 8 }}>
        {label}
      </Text>
      {value && (
        <Text
          numberOfLines={1}
          style={{ color: onPress ? colors.accentText : colors.textMuted, fontSize: 14, marginRight: 8, maxWidth: '45%', fontFamily: onPress ? 'Inter-Medium' : undefined }}
        >
          {value}
        </Text>
      )}
      {rightElement}
      {onPress && !rightElement && (
        <Text style={{ color: colors.textMuted, fontSize: 18 }}>›</Text>
      )}
    </TouchableOpacity>
  );
}

// Bottom sheet with one radio option per choice; saves on tap.
function PrivacyOptionSheet<T extends string>({
  def,
  value,
  saving,
  onSelect,
  onClose,
  colors,
}: {
  def: PrivacySettingDef<T> | null;
  value: T | undefined;
  saving: boolean;
  onSelect: (value: T) => void;
  onClose: () => void;
  colors: ThemeColors;
}) {
  return (
    <Modal visible={!!def} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.45)' }} onPress={onClose} accessibilityLabel="Close" />
      {def && (
        <View
          style={{
            backgroundColor: colors.bgCard,
            borderTopLeftRadius: 24,
            borderTopRightRadius: 24,
            borderTopWidth: 1,
            borderColor: colors.border,
            paddingHorizontal: 20,
            paddingTop: 12,
            paddingBottom: 36,
          }}
        >
          <View style={{ width: 40, height: 4, borderRadius: 2, backgroundColor: colors.border, alignSelf: 'center', marginBottom: 16 }} />
          <Text accessibilityRole="header" style={{ color: colors.textPrimary, fontSize: 20, fontFamily: 'SpaceGrotesk-Bold' }}>
            {def.title}
          </Text>
          <Text style={{ color: colors.textSecondary, fontSize: 14, lineHeight: 20, marginTop: 4, marginBottom: 16 }}>
            {def.subtitle}
          </Text>
          <View accessibilityRole="radiogroup" style={{ gap: 10 }}>
            {def.options.map((opt) => {
              const selected = opt.value === value;
              return (
                <TouchableOpacity
                  key={opt.value}
                  onPress={() => onSelect(opt.value)}
                  disabled={saving}
                  activeOpacity={0.75}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: selected, disabled: saving }}
                  accessibilityLabel={`${opt.label}. ${opt.description}`}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    padding: 14,
                    borderRadius: 16,
                    borderWidth: selected ? 2 : 1,
                    borderColor: selected ? colors.buttonSecondaryBorder : colors.border,
                    backgroundColor: selected ? colors.accentSoft : colors.bg,
                  }}
                >
                  <View style={{ flex: 1, marginRight: 12 }}>
                    <Text style={{ color: colors.textPrimary, fontSize: 15, fontFamily: 'Inter-SemiBold' }}>{opt.label}</Text>
                    <Text style={{ color: colors.textSecondary, fontSize: 13, lineHeight: 18, marginTop: 2 }}>{opt.description}</Text>
                  </View>
                  {saving && selected ? (
                    <ActivityIndicator color={colors.accentText} />
                  ) : (
                    <View
                      style={{
                        width: 22,
                        height: 22,
                        borderRadius: 11,
                        borderWidth: 2,
                        borderColor: selected ? colors.accentText : colors.textMuted,
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      {selected && <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: colors.accentText }} />}
                    </View>
                  )}
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
      )}
    </Modal>
  );
}

type SheetKey = 'trust_score_visibility' | 'shout_permission' | 'review_visibility';
const SHEET_DEFS = {
  trust_score_visibility: TRUST_SCORE_SETTING,
  shout_permission: SHOUT_SETTING,
  review_visibility: REVIEW_SETTING,
} as const;

export default function SettingsScreen() {
  const { profile } = useSession();
  const { signOut, deleteAccount } = useAuth();
  const subscription = useSubscription();
  const [isDeleting, setIsDeleting] = useState(false);
  const { colors } = useTheme();
  const notificationPrefs = useNotificationPrefs();

  const privacy = usePrivacySettings();
  const [openSheet, setOpenSheet] = useState<SheetKey | null>(null);

  const selectPrivacyOption = async (value: string) => {
    if (!openSheet) return;
    const key = openSheet;
    if (privacy.values[key] === value) {
      setOpenSheet(null);
      return;
    }
    const result = await privacy.update(key, value as never);
    if (result.error) {
      Alert.alert('Couldn\'t save', `${result.error.message}\n\nYour previous setting is still on.`);
      return;
    }
    setOpenSheet(null);
  };

  const toggleContactDiscovery = async (next: boolean) => {
    const result = await privacy.update('contact_discovery', next);
    if (result.error) Alert.alert('Couldn\'t save', result.error.message);
  };

  const handleDeleteContacts = () => {
    Alert.alert(
      'Delete uploaded contacts?',
      'This removes the scrambled (hashed) copies of your contacts we use to find people you both know. Your phone\'s contacts aren\'t touched. You can re-import them later from Add someone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            const result = await privacy.deleteUploadedContacts();
            Alert.alert(result.error ? 'Couldn\'t delete' : 'Deleted', result.error?.message ?? 'Your uploaded contacts have been removed.');
          },
        },
      ],
    );
  };

  const handleSignOut = () => {
    Alert.alert(
      'Sign Out',
      'Are you sure you want to sign out of MyConnect?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Sign Out',
          style: 'destructive',
          onPress: async () => {
            await signOut();
            router.replace('/(auth)/welcome');
          },
        },
      ],
    );
  };

  const handleChangeEmail = () => {
    Alert.prompt(
      'Change Email',
      'Enter your new email address:',
      async (newEmail) => {
        if (!newEmail?.trim()) return;
        const { error } = await supabase.auth.updateUser({ email: newEmail.trim().toLowerCase() });
        if (error) {
          Alert.alert('Error', error.message);
        } else {
          Alert.alert(
            'Confirm your new email',
            `A confirmation link has been sent to ${newEmail.trim()}. Click it to complete the change.`,
          );
        }
      },
      'plain-text',
      profile?.email ?? '',
    );
  };

  const handleDeleteAccount = () => {
    Alert.alert(
      'Delete Account',
      'This will permanently delete your profile, trust score, and all Konnect Points. This cannot be undone.' +
        (subscription.isPaid
          ? '\n\nDeleting your account doesn\'t cancel your subscription. Cancel it first in your App Store account settings so you aren\'t charged again.'
          : ''),
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete Account',
          style: 'destructive',
          onPress: () => {
            // Second confirmation: this is irreversible.
            Alert.alert('Are you sure?', 'Your account and all its data will be deleted permanently.', [
              { text: 'Keep my account', style: 'cancel' },
              {
                text: 'Delete permanently',
                style: 'destructive',
                onPress: async () => {
                  setIsDeleting(true);
                  const result = await deleteAccount();
                  setIsDeleting(false);
                  if (result.error) {
                    Alert.alert('Couldn\'t delete account', result.error.message);
                    return;
                  }
                  router.replace('/(auth)/welcome');
                },
              },
            ]);
          },
        },
      ],
    );
  };

  const openLink = (url: string) => {
    void WebBrowser.openBrowserAsync(url);
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={['top']}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        {/* Header */}
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingTop: 16, marginBottom: 24 }}>
          <View style={{ marginRight: 16 }}><TextLink label="← Back" accessibilityLabel="Back" align="left" onPress={() => router.back()} /></View>
          <Text style={{ color: colors.textPrimary, fontSize: 24, fontFamily: 'SpaceGrotesk-Bold' }}>Settings</Text>
        </View>

        {/* Profile summary */}
        {profile && (
          <View style={{ paddingHorizontal: 20, marginBottom: 24 }}>
            <Card variant="bordered">
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Avatar
                  name={profile.full_name}
                  avatarUrl={profile.avatar_url}
                  trustTier={profile.trust_tier}
                  size="md"
                  showTierRing
                />
                <View style={{ marginLeft: 12 }}>
                  <Text style={{ color: colors.textPrimary, fontFamily: 'Inter-SemiBold', fontSize: 16 }}>{profile.full_name}</Text>
                  <Text style={{ color: colors.textMuted, fontSize: 14, marginTop: 2 }}>{profile.email}</Text>
                </View>
              </View>
            </Card>
          </View>
        )}

        {/* Account */}
        <View style={{ paddingHorizontal: 20, marginBottom: 20 }}>
          <SectionLabel title="Account" colors={colors} />
          <Card variant="bordered">
            <SettingRow colors={colors} label="Edit Profile" onPress={() => router.push('/(app)/profile-edit')} />
            <SettingRow colors={colors} label="Change Email" onPress={handleChangeEmail} />
            <SettingRow colors={colors} label="Set / Change Password" onPress={() => router.push('/(app)/change-password')} />
            {subscription.enabled ? (
              <SettingRow
                colors={colors}
                label="Subscription"
                value={subscription.isPaid ? TIER_LABELS[subscription.tier] : 'Upgrade'}
                onPress={() => router.push('/(app)/upgrade')}
              />
            ) : (
              // Read-only during beta: paid plans aren't available yet (no onPress → not tappable).
              <SettingRow colors={colors} label="Subscription" value={profile?.is_premium ? 'Premium' : 'Free (beta)'} />
            )}
          </Card>
        </View>

        {/* Notifications */}
        <View style={{ paddingHorizontal: 20, marginBottom: 20 }}>
          <SectionLabel title="Notifications" colors={colors} />
          <Card variant="bordered">
            {notificationPrefs.permission !== 'granted' && notificationPrefs.permission !== 'unknown' && (
              <SettingRow
                colors={colors}
                label="Push notifications are off"
                value={notificationPrefs.permission === 'denied' ? 'Open Settings' : 'Turn on'}
                onPress={() => void notificationPrefs.enablePush()}
              />
            )}
            {NOTIFICATION_PREF_ROWS.map(({ key, label }) => (
              <SettingRow
                key={key}
                colors={colors}
                label={label}
                rightElement={
                  <Switch
                    value={notificationPrefs.prefs[key]}
                    onValueChange={async (v) => {
                      const result = await notificationPrefs.update(key, v);
                      if (result.error) Alert.alert('Couldn\'t save', 'Please try again.');
                    }}
                    trackColor={{ false: colors.border, true: '#4F6EF7' }}
                    thumbColor="#ffffff"
                    accessibilityLabel={label}
                  />
                }
              />
            ))}
          </Card>
        </View>

        {/* Privacy & Trust */}
        <View style={{ paddingHorizontal: 20, marginBottom: 20 }}>
          <SectionLabel title="Privacy & Trust" colors={colors} />
          <Card variant="bordered">
            {(Object.keys(SHEET_DEFS) as SheetKey[]).map((key) => {
              const def = SHEET_DEFS[key] as PrivacySettingDef<string>;
              return (
                <SettingRow
                  key={key}
                  colors={colors}
                  label={def.title}
                  value={optionFor(def, privacy.values[key]).label}
                  onPress={() => setOpenSheet(key)}
                />
              );
            })}
            <SettingRow
              colors={colors}
              label="Match me through shared contacts"
              rightElement={
                <Switch
                  value={privacy.values.contact_discovery}
                  onValueChange={(v) => void toggleContactDiscovery(v)}
                  disabled={privacy.savingKey === 'contact_discovery'}
                  trackColor={{ false: colors.border, true: colors.buttonPrimaryFill }}
                  thumbColor="#ffffff"
                  accessibilityLabel="Match me through shared contacts"
                />
              }
            />
            <SettingRow colors={colors} label="Delete my uploaded contacts" onPress={handleDeleteContacts} />
            {LINKS.privacyPolicy && (
              <SettingRow colors={colors} label="Data & Privacy Policy" onPress={() => openLink(LINKS.privacyPolicy!)} />
            )}
          </Card>
        </View>

        {/* Support */}
        <View style={{ paddingHorizontal: 20, marginBottom: 20 }}>
          <SectionLabel title="Support" colors={colors} />
          <Card variant="bordered">
            {LINKS.helpCenter && (
              <SettingRow colors={colors} label="Help Center" onPress={() => openLink(LINKS.helpCenter!)} />
            )}
            {LINKS.supportEmail && (
              <SettingRow
                colors={colors}
                label="Contact Support"
                onPress={() => void Linking.openURL(`mailto:${LINKS.supportEmail}`)}
              />
            )}
            {LINKS.terms && (
              <SettingRow colors={colors} label="Terms of Service" onPress={() => openLink(LINKS.terms!)} />
            )}
            <SettingRow colors={colors} label="App version" value={Constants.expoConfig?.version ?? '—'} />
          </Card>
        </View>

        {/* Danger zone */}
        <View style={{ paddingHorizontal: 20, marginBottom: 20 }}>
          <Card variant="bordered">
            <SettingRow colors={colors} label="Sign Out" onPress={handleSignOut} destructive />
            <SettingRow
              colors={colors}
              label={isDeleting ? 'Deleting account…' : 'Delete Account'}
              onPress={isDeleting ? undefined : handleDeleteAccount}
              rightElement={isDeleting ? <ActivityIndicator color="#EF4444" /> : undefined}
              destructive
            />
          </Card>
        </View>
      </ScrollView>

      <PrivacyOptionSheet
        def={openSheet ? (SHEET_DEFS[openSheet] as PrivacySettingDef<string>) : null}
        value={openSheet ? privacy.values[openSheet] : undefined}
        saving={!!openSheet && privacy.savingKey === openSheet}
        onSelect={(v) => void selectPrivacyOption(v)}
        onClose={() => setOpenSheet(null)}
        colors={colors}
      />
    </SafeAreaView>
  );
}
