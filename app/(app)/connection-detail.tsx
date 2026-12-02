import { useEffect, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  Alert,
} from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Avatar } from '../../src/components/Avatar';
import { Card } from '../../src/components/Card';
import { TrustBadge } from '../../src/components/TrustBadge';
import { KonnectPointsBadge } from '../../src/components/KonnectPointsBadge';
import { Button } from '../../src/components/Button';
import { LoadingSpinner } from '../../src/components/LoadingSpinner';
import { db, supabase, PUBLIC_PROFILE_COLUMNS } from '../../src/lib/supabase';
import { useSession } from '../../src/hooks/useSession';
import { useTheme } from '../../src/hooks/useTheme';
import { useTrustScores } from '../../src/hooks/useVisibleTrustScores';
import {
  formatSkillTag,
  formatCompletionRate,
  formatDate,
  getTierColor,
} from '../../src/utils';
import type { UserProfile } from '../../src/types';
import { TextLink } from '../../src/components/TextLink';

export default function ConnectionDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { userId } = useSession();

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [isLoading, setIsLoading] = useState(!!id);
  const [error, setError] = useState<string | null>(null);
  const scoreOf = useTrustScores([profile?.id]);

  useEffect(() => {
    if (!id) return;

    setIsLoading(true);
    db.profiles()
      .select(PUBLIC_PROFILE_COLUMNS)
      .eq('id', id)
      .single()
      .then(({ data, error: fetchError }) => {
        if (fetchError) {
          setError(fetchError.message);
        } else {
          setProfile(data as UserProfile);
        }
        setIsLoading(false);
      });
  }, [id]);

  // "Ask <name>": only offered if their "Who can shout-out to me" allows you.
  const [canAsk, setCanAsk] = useState<boolean | null>(null);
  useEffect(() => {
    if (!id || id === userId) return;
    let cancelled = false;
    void supabase.rpc('can_ask', { p_user: id }).then(({ data }) => {
      if (!cancelled) setCanAsk(data === true);
    });
    return () => {
      cancelled = true;
    };
  }, [id, userId]);

  const firstName = (profile?.full_name ?? '').trim().split(/\s+/)[0] || 'them';
  const handleAsk = () => {
    if (!profile) return;
    router.push({ pathname: '/(app)/shout', params: { toId: profile.id, toName: profile.full_name } });
  };

  const handleRemoveConnection = () => {
    Alert.alert(
      'Remove Connection',
      `Remove ${profile?.full_name} from your Circle of Trust?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: async () => {
            if (!userId || !profile) return;
            const { error: removeError } = await db
              .connections()
              .delete()
              .or(
                `and(requester_id.eq.${userId},addressee_id.eq.${profile.id}),` +
                  `and(requester_id.eq.${profile.id},addressee_id.eq.${userId})`,
              );
            if (removeError) {
              Alert.alert('Couldn\'t remove', removeError.message);
              return;
            }
            router.back();
          },
        },
      ],
    );
  };

  const { colors } = useTheme();

  if (isLoading) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center' }} edges={['top']}>
        <LoadingSpinner label="Loading profile…" />
      </SafeAreaView>
    );
  }

  if (error || !profile) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32 }} edges={['top']}>
        <Text style={{ fontSize: 36, marginBottom: 16 }}>😕</Text>
        <Text style={{ color: colors.textPrimary, fontFamily: 'Inter-SemiBold', fontSize: 18, marginBottom: 8, textAlign: 'center' }}>
          Couldn't load this profile
        </Text>
        <Button label="Go Back" onPress={() => router.back()} variant="ghost" />
      </SafeAreaView>
    );
  }

  const tierColor = getTierColor(profile.trust_tier);
  const isOwnProfile = userId === profile.id;

  const stats = [
    { label: 'Completions', value: profile.total_completions.toString() },
    { label: 'Rate', value: formatCompletionRate(profile.completion_rate) },
    {
      label: 'Avg Response',
      value: profile.response_time_median_hours != null
        ? `${profile.response_time_median_hours.toFixed(1)}h`
        : '—',
    },
    { label: 'Trust Score', value: scoreOf(profile.id) != null ? `${scoreOf(profile.id)}/100` : 'Private' },
  ];

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={['top']}>
      {/* Header */}
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingTop: 16, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: colors.border }}>
        <TextLink label="← Back" accessibilityLabel="Back" align="left" onPress={() => router.back()} />
        <Text style={{ color: colors.textPrimary, fontFamily: 'SpaceGrotesk-Bold', fontSize: 16 }}>Profile</Text>
        <View style={{ width: 48 }} />
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 60 }}
      >
        <View style={{ paddingHorizontal: 20, paddingTop: 20, gap: 16 }}>

          {/* Identity card */}
          <Card variant="elevated">
            <View style={{ alignItems: 'center', paddingVertical: 16 }}>
              <Avatar
                name={profile.full_name}
                avatarUrl={profile.avatar_url}
                trustTier={profile.trust_tier}
                size="xl"
                showTierRing
              />
              <Text style={{ color: colors.textPrimary, fontSize: 24, fontFamily: 'SpaceGrotesk-Bold', marginTop: 16 }}>
                {profile.full_name}
              </Text>
              {profile.headline && (
                <Text style={{ color: colors.textSecondary, fontSize: 16, marginTop: 4, textAlign: 'center' }}>
                  {profile.headline}
                </Text>
              )}
              {profile.location && (
                <Text style={{ color: colors.textMuted, fontSize: 14, marginTop: 4 }}>📍 {profile.location}</Text>
              )}

              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 16 }}>
                <TrustBadge tier={profile.trust_tier} score={scoreOf(profile.id) ?? 0} showScore={scoreOf(profile.id) != null} />
                <KonnectPointsBadge points={profile.konnect_points} size="sm" />
              </View>

              {profile.is_premium && (
                <View style={{ marginTop: 12, backgroundColor: colors.accentSoft, borderWidth: 1, borderColor: colors.accentBorder, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 4 }}>
                  <Text style={{ color: colors.accentText, fontSize: 12, fontFamily: 'Inter-SemiBold' }}>
                    ✦ Premium Member
                  </Text>
                </View>
              )}
            </View>

            {profile.bio && (
              <View style={{ borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 16, marginTop: 8 }}>
                <Text style={{ color: colors.textSecondary, fontSize: 14, lineHeight: 20, textAlign: 'center' }}>
                  {profile.bio}
                </Text>
              </View>
            )}
          </Card>

          {/* Stats */}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
            {stats.map((stat) => (
              <Card key={stat.label} variant="bordered" style={{ flex: 1, minWidth: '40%', alignItems: 'center', paddingVertical: 16 }}>
                <Text style={{ color: colors.textPrimary, fontSize: 24, fontFamily: 'Inter-Bold' }}>{stat.value}</Text>
                <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 4, textAlign: 'center' }}>{stat.label}</Text>
              </Card>
            ))}
          </View>

          {/* Skills */}
          {profile.skill_tags.length > 0 && (
            <Card variant="bordered">
              <Text style={{ color: colors.textMuted, fontSize: 12, fontFamily: 'Inter-SemiBold', textTransform: 'uppercase', letterSpacing: 1, marginBottom: 12 }}>
                Skills
              </Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {profile.skill_tags.map((tag) => (
                  <View
                    key={tag}
                    style={{ backgroundColor: colors.accentSoft, borderWidth: 1, borderColor: colors.accentBorder, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 6 }}
                  >
                    <Text style={{ color: colors.accentText, fontSize: 14, fontFamily: 'Inter-Medium' }}>
                      {formatSkillTag(tag)}
                    </Text>
                  </View>
                ))}
              </View>
            </Card>
          )}

          {/* Trust tier context */}
          <View
            style={{ borderRadius: 16, paddingHorizontal: 16, paddingVertical: 12, borderWidth: 1, backgroundColor: `${tierColor}1F`, borderColor: `${tierColor}59`, flexDirection: 'row', alignItems: 'center', gap: 12 }}
          >
            <TrustBadge tier={profile.trust_tier} size="sm" />
            <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 13, fontFamily: 'Inter-SemiBold', marginBottom: 2, color: colors.textPrimary }}>
              {profile.trust_tier} member
            </Text>
            <Text style={{ color: colors.textSecondary, fontSize: 12, lineHeight: 18 }}>
              Member since {formatDate(profile.joined_at)}
            </Text>
            </View>
          </View>

          {/* Actions */}
          {!isOwnProfile && (
            <View style={{ gap: 12, marginTop: 8 }}>
              {canAsk === true && (
                <Button label={`Ask ${firstName}`} onPress={handleAsk} fullWidth size="lg" />
              )}
              {canAsk === false && (
                <Text style={{ color: colors.textMuted, fontSize: 13, textAlign: 'center' }}>
                  {firstName} isn't taking direct requests right now.
                </Text>
              )}
              <Button
                label="Remove from Circle"
                onPress={handleRemoveConnection}
                variant="ghost"
                fullWidth
                size="md"
              />
            </View>
          )}

        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
