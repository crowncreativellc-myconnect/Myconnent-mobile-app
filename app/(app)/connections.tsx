import { useState, useRef, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  FlatList,
  TextInput,
  TouchableOpacity,
  Animated,
  RefreshControl,
} from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Avatar } from '../../src/components/Avatar';
import { TrustBadge } from '../../src/components/TrustBadge';
import { Button } from '../../src/components/Button';
import { ScreenHeader } from '../../src/components/ScreenHeader';
import { CircleIcon } from '../../src/components/TabIcons';
import { EmptyState } from '../../src/components/EmptyState';
import { formatSkillTag, formatCompletionRate, useReduceMotion } from '../../src/utils';
import { useTheme } from '../../src/hooks/useTheme';
import { useConnections } from '../../src/hooks/useConnections';
import { useTrustScores } from '../../src/hooks/useVisibleTrustScores';
import { LoadingSpinner } from '../../src/components/LoadingSpinner';
import { CircleRequestsCard } from '../../src/components/CircleRequestsCard';
import { refreshCircleRequests } from '../../src/hooks/useCircleRequests';
import type { UserProfile } from '../../src/types';

interface AnimatedConnectionCardProps {
  profile: UserProfile;
  onPress: (profile: UserProfile) => void;
  index: number;
  /** null when hidden by their privacy setting */
  score: number | null;
}

function AnimatedConnectionCard({ profile, onPress, index, score }: AnimatedConnectionCardProps) {
  const fadeAnim = useRef(new Animated.Value(0)).current;
  const slideAnim = useRef(new Animated.Value(16)).current;
  const reduceMotion = useReduceMotion();
  const { colors } = useTheme();

  useEffect(() => {
    if (reduceMotion) {
      fadeAnim.setValue(1);
      slideAnim.setValue(0);
      return;
    }
    Animated.parallel([
      Animated.timing(fadeAnim, {
        toValue: 1,
        duration: 300,
        delay: index * 60,
        useNativeDriver: true,
      }),
      Animated.timing(slideAnim, {
        toValue: 0,
        duration: 300,
        delay: index * 60,
        useNativeDriver: true,
      }),
    ]).start();
  }, [reduceMotion, index, fadeAnim, slideAnim]);

  return (
    <Animated.View style={{ opacity: fadeAnim, transform: [{ translateY: slideAnim }] }}>
      <TouchableOpacity
        activeOpacity={0.75}
        onPress={() => onPress(profile)}
        style={{
          backgroundColor: colors.bgCard,
          borderRadius: 16,
          padding: 16,
          marginBottom: 12,
          borderWidth: 1,
          borderColor: colors.borderGlass,
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 12 }}>
          <Avatar
            name={profile.full_name}
            avatarUrl={profile.avatar_url}
            trustTier={profile.trust_tier}
            size="md"
            showTierRing
          />
          <View style={{ flex: 1, marginLeft: 12 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <Text style={{ color: colors.textPrimary, fontFamily: 'Inter-SemiBold', fontSize: 15 }}>
                {profile.full_name}
              </Text>
              <TrustBadge tier={profile.trust_tier} size="sm" />
            </View>
            <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 2 }}>{profile.headline}</Text>
            <Text style={{ color: colors.textMuted, fontSize: 12 }}>{profile.location}</Text>
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            {score != null && (
              <Text style={{ color: colors.accentText, fontSize: 12, fontFamily: 'Inter-SemiBold' }}>⬡ {score}</Text>
            )}
            <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 2 }}>
              {formatCompletionRate(profile.completion_rate)}
            </Text>
          </View>
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {profile.skill_tags.slice(0, 4).map((tag) => (
            <View
              key={tag}
              style={{
                backgroundColor: colors.bgElevated,
                borderRadius: 8,
                paddingHorizontal: 8,
                paddingVertical: 2,
              }}
            >
              <Text style={{ color: colors.textSecondary, fontSize: 11 }}>{formatSkillTag(tag)}</Text>
            </View>
          ))}
          {profile.skill_tags.length > 4 && (
            <View style={{ backgroundColor: colors.bgElevated, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 2 }}>
              <Text style={{ color: colors.textMuted, fontSize: 11 }}>+{profile.skill_tags.length - 4}</Text>
            </View>
          )}
        </View>
      </TouchableOpacity>
    </Animated.View>
  );
}

type FilterType = 'all' | 'trusted' | 'founding';

const FILTER_LABELS: Record<FilterType, string> = {
  all: 'All',
  trusted: 'Trusted+',
  founding: 'Founding',
};

export default function ConnectionsScreen() {
  const { colors } = useTheme();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<FilterType>('all');
  const { connections, isLoading, error, refresh } = useConnections();

  // New circle requests show at the top of the list; check each visit.
  useFocusEffect(
    useCallback(() => {
      void refreshCircleRequests();
    }, []),
  );
  const scoreOf = useTrustScores(connections.map((c) => c.id));

  const filters: FilterType[] = ['all', 'trusted', 'founding'];

  const filtered = connections.filter((c) => {
    const matchSearch =
      !search ||
      c.full_name.toLowerCase().includes(search.toLowerCase()) ||
      c.skill_tags.some((t) => t.includes(search.toLowerCase()));
    const matchFilter =
      filter === 'all' ||
      (filter === 'trusted' && (c.trust_tier === 'Trusted' || c.trust_tier === 'Founding')) ||
      (filter === 'founding' && c.trust_tier === 'Founding');
    return matchSearch && matchFilter;
  });

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={['top']}>
      <ScreenHeader
        title="Circle of Trust"
        titleIcon={<CircleIcon size={40} active />}
        rightElement={
          <View style={{ backgroundColor: colors.accentSoft, borderWidth: 1, borderColor: colors.accentBorder, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 4 }}>
            <Text style={{ color: colors.accentText, fontSize: 13, fontFamily: 'Inter-SemiBold' }}>
              {connections.length} {connections.length === 1 ? 'connection' : 'connections'}
            </Text>
          </View>
        }
      />

      <View style={{ flex: 1, overflow: 'hidden' }}>
        <View
          style={{
            paddingHorizontal: 20,
            paddingTop: 16,
            paddingBottom: 14,
            borderBottomWidth: 1,
            borderBottomColor: colors.border,
          }}
        >
          {/* Search */}
          <View
            style={{
              backgroundColor: colors.bgCard,
              borderWidth: 1,
              borderColor: colors.border,
              borderRadius: 16,
              paddingHorizontal: 16,
              paddingVertical: 12,
              flexDirection: 'row',
              alignItems: 'center',
              marginBottom: 12,
            }}
          >
            <Text style={{ color: colors.textMuted, marginRight: 8 }}>🔍</Text>
            <TextInput
              value={search}
              onChangeText={setSearch}
              placeholder="Search by name or skill…"
              placeholderTextColor={colors.textMuted}
              style={{ flex: 1, color: colors.textPrimary, fontSize: 14, backgroundColor: 'transparent' }}
            />
          </View>

          {/* Filter pills */}
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {filters.map((f) => {
              const active = filter === f;
              return (
                <TouchableOpacity
                  key={f}
                  onPress={() => setFilter(f)}
                  activeOpacity={0.75}
                  style={{ borderRadius: 999 }}
                >
                  {active ? (
                    <View
                      style={{ paddingHorizontal: 16, paddingVertical: 7, borderRadius: 999, backgroundColor: colors.buttonPrimaryFill }}
                    >
                      <Text style={{ color: colors.buttonPrimaryText, fontSize: 14, fontFamily: 'Inter-SemiBold' }}>
                        {FILTER_LABELS[f]}
                      </Text>
                    </View>
                  ) : (
                    <View
                      style={{
                        paddingHorizontal: 16,
                        paddingVertical: 7,
                        backgroundColor: colors.bgCard,
                        borderWidth: 1,
                        borderColor: colors.border,
                        borderRadius: 999,
                      }}
                    >
                      <Text style={{ color: colors.textSecondary, fontSize: 14, fontFamily: 'Inter-Medium' }}>
                        {FILTER_LABELS[f]}
                      </Text>
                    </View>
                  )}
                </TouchableOpacity>
              );
            })}
          </View>

          {/* Same flow as Home → "+ Add someone": pick from contacts or add by
              email, then we email each person their own invite (with Nudge). */}
          <Button
            label="+ Invite a trusted connection"
            onPress={() => router.push('/(onboarding)/circle-intro')}
            size="md"
            fullWidth
            className="mt-3"
          />
        </View>

        <FlatList
          data={filtered}
          keyExtractor={(item) => item.id}
          style={{ flex: 1 }}
          renderItem={({ item, index }) => (
            <View style={{ paddingHorizontal: 20 }}>
              <AnimatedConnectionCard
                profile={item}
                index={index}
                score={scoreOf(item.id)}
                onPress={(p) =>
                  router.push({ pathname: '/(app)/connection-detail', params: { id: p.id } })
                }
              />
            </View>
          )}
          ListHeaderComponent={
            <View style={{ paddingHorizontal: 20 }}>
              <CircleRequestsCard onAccepted={() => void refresh()} />
            </View>
          }
          refreshControl={
            <RefreshControl
              refreshing={isLoading && connections.length > 0}
              onRefresh={() => {
                void refresh();
                void refreshCircleRequests();
              }}
            />
          }
          ListEmptyComponent={
            isLoading ? (
              <LoadingSpinner label="Loading your circle…" />
            ) : error ? (
              <EmptyState emoji="😕" title="Couldn't load connections" subtitle={error} />
            ) : connections.length === 0 ? (
              <EmptyState
                emoji="🔗"
                title="Your circle is empty"
                subtitle="Invite people you trust — they'll show up here once they join."
              />
            ) : (
              <EmptyState
                emoji="🔍"
                title="No connections found"
                subtitle="No connections match your search."
              />
            )
          }
          ListFooterComponent={<View style={{ height: 24 }} />}
          contentContainerStyle={{ paddingTop: 16 }}
          showsVerticalScrollIndicator={false}
        />
      </View>

    </SafeAreaView>
  );
}
