import { useCallback, useEffect, useRef } from 'react';
import {
  View,
  Text,
  FlatList,
  RefreshControl,
  TouchableOpacity,
  Animated,
  Alert,
} from 'react-native';
import { router } from 'expo-router';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ShoutCard } from '../../src/components/ShoutCard';
import { KonnectPointsBadge } from '../../src/components/KonnectPointsBadge';
import { Avatar } from '../../src/components/Avatar';
import { LoadingSpinner } from '../../src/components/LoadingSpinner';
import { TrustBadge } from '../../src/components/TrustBadge';
import { EmptyState } from '../../src/components/EmptyState';
import { useSession } from '../../src/hooks/useSession';
import { useShouts } from '../../src/hooks/useShouts';
import { useShoutStore } from '../../src/store/shoutStore';
import { useReduceMotion } from '../../src/utils';
import { Logo, LOGO_COLORS } from '../../src/components/Logo';
import { brand } from '../../src/theme';
import { ShoutIcon } from '../../src/components/ShoutIcon';
import { useTheme } from '../../src/hooks/useTheme';
import { CircleOfTrustCard } from '../../src/components/CircleOfTrustCard';
import { CircleRequestsCard } from '../../src/components/CircleRequestsCard';
import { refreshCircleRequests } from '../../src/hooks/useCircleRequests';
import { SetupChecklist, type ChecklistItem } from '../../src/components/SetupChecklist';
import { useCircle } from '../../src/hooks/useCircle';
import { useCircleStore } from '../../src/store/circleStore';
import { CIRCLE_GOAL, INVITE_LINK_PLACEHOLDER, getCircleProgress, type CircleInvite } from '../../src/lib/circleInvites';
import type { ShoutOut } from '../../src/types';
import { TextLink } from '../../src/components/TextLink';

const HEADER_CONTENT_HEIGHT = 62; // visible header below the status bar

type FeedItem =
  | { type: 'shout'; shout: ShoutOut; index: number }
  | { type: 'divider'; label: string };

export default function HomeScreen() {
  const insets = useSafeAreaInsets();
  const headerHeight = insets.top + HEADER_CONTENT_HEIGHT;

  const { profile } = useSession();
  const { activeShouts, isFetching, refreshFeed, deleteShout } = useShouts();
  const setSelectedShout = useShoutStore((s) => s.setSelectedShout);
  const reduceMotion = useReduceMotion();
  const { colors } = useTheme();

  const greetingFade = useRef(new Animated.Value(0)).current;

  // ─── Circle of Trust ───────────────────────────────────────────────────────
  const { invites, refresh: refreshCircle, nudge, textInvites, removeInvite } = useCircle({ live: true });
  const showStartedBanner = useCircleStore((s) => s.showStartedBanner);
  const setShowStartedBanner = useCircleStore((s) => s.setShowStartedBanner);
  const setIdsToSend = useCircleStore((s) => s.setIdsToSend);
  const circle = getCircleProgress(invites);

  const goAddSomeone = useCallback(() => router.push('/(onboarding)/circle-intro'), []);

  const goSendInvites = useCallback(
    (ids: string[]) => {
      setIdsToSend(ids);
      router.push('/(onboarding)/send-invites');
    },
    [setIdsToSend],
  );

  const handleNudge = useCallback(
    async (invite: CircleInvite) => {
      // Texted invites get their reminder by text too, from the user's phone.
      if (invite.channel === 'sms' && invite.invitee_phone) {
        const reminder =
          `Hi ${invite.invitee_name.split(/\s+/)[0]}, just a friendly reminder: I added you to my Circle of Trust ` +
          `on MyKonnect and would love for you to join. ${INVITE_LINK_PLACEHOLDER}`;
        const result = await textInvites([invite], reminder);
        if (result.error) Alert.alert('Couldn\'t open Messages', result.error.message);
        void refreshCircle();
        return;
      }
      const result = await nudge(invite.id);
      if (result.error) {
        Alert.alert('Couldn\'t send nudge', result.error.message);
      } else if (result.data && !result.data.nudged) {
        const why = {
          not_pending: `${invite.invitee_name} has already joined or isn't invited yet.`,
          max_reached: `You've already nudged ${invite.invitee_name} 3 times.`,
          cooldown: 'You can nudge each person once every 24 hours.',
        }[result.data.reason];
        Alert.alert('Not yet', why);
        void refreshCircle();
      }
    },
    [nudge, textInvites, refreshCircle],
  );

  const handleRemove = useCallback(
    async (invite: CircleInvite) => {
      const result = await removeInvite(invite.id);
      if (result.error) Alert.alert('Couldn\'t remove', result.error.message);
    },
    [removeInvite],
  );

  const draftIds = invites.filter((i) => i.status === 'draft').map((i) => i.id);
  const checklist: ChecklistItem[] = [
    { key: 'account', label: 'Create your account', done: true },
    {
      key: 'people',
      label: `Add ${CIRCLE_GOAL} people to your circle`,
      done: !circle.needsMorePeople,
      onPress: goAddSomeone,
    },
    {
      key: 'invites',
      label: 'Send your invites',
      done: circle.drafts === 0 && circle.pending + circle.joined > 0,
      onPress: draftIds.length > 0 ? () => goSendInvites(draftIds) : goAddSomeone,
    },
    { key: 'joined', label: 'Get your first person to join', done: circle.joined > 0 },
    {
      key: 'photo',
      label: 'Add a profile photo',
      done: !!profile?.avatar_url,
      onPress: () => router.push('/(app)/profile-edit'),
    },
  ];
  const checklistDone = checklist.every((i) => i.done);

  useEffect(() => {
    if (reduceMotion) {
      greetingFade.setValue(1);
      return;
    }
    Animated.timing(greetingFade, {
      toValue: 1,
      duration: 400,
      delay: 400,
      useNativeDriver: true,
    }).start();
  }, [reduceMotion, greetingFade]);

  const source = activeShouts;

  // Top section: your own shout-outs, your circle's, and ones matched to you
  // from your circle. "Extended circle": shout-outs from further out that
  // were matched to you (you can only see those because you were matched).
  const isExtended = (s: typeof source[number]) =>
    s.author_id !== profile?.id &&
    (s.match_degree ?? 1) >= 2 &&
    !!profile?.id &&
    (s.matched_user_ids ?? []).includes(profile.id);
  const firstDegree = source.filter((s) => !isExtended(s));
  const secondDegree = source.filter(isExtended);

  let shoutIndex = 0;
  const feedItems: FeedItem[] = [
    ...firstDegree.map((s): FeedItem => ({ type: 'shout', shout: s, index: shoutIndex++ })),
    ...(secondDegree.length > 0
      ? [
          { type: 'divider', label: 'From your extended circle' } as FeedItem,
          ...secondDegree.map((s): FeedItem => ({ type: 'shout', shout: s, index: shoutIndex++ })),
        ]
      : []),
  ];

  const handleDeleteShout = useCallback(
    async (shoutId: string) => {
      const result = await deleteShout(shoutId);
      if (result.error) Alert.alert('Error', result.error.message);
    },
    [deleteShout],
  );

  const handleShoutPress = useCallback(
    (shout: ShoutOut) => {
      if (!profile) return;
      // Anything in your feed is yours to open: your own, matched to you, or
      // from your circle (the database only returns those). The detail
      // screen has Respond / Open Chat / Find matches again.
      setSelectedShout(shout);
      router.push({ pathname: '/(app)/shout/[id]', params: { id: shout.id } });
    },
    [profile, setSelectedShout],
  );

  const ListHeader = () => (
    <View style={{ paddingTop: headerHeight }}>
      {/* Trust profile card */}
      {profile && (
        <View style={{ paddingHorizontal: 20, paddingTop: 16, paddingBottom: 16 }}>
          <View
            style={{
              borderRadius: 20,
              overflow: 'hidden',
              shadowColor: '#4F6EF7',
              shadowOffset: { width: 0, height: 6 },
              shadowOpacity: 0.25,
              shadowRadius: 16,
              elevation: 8,
            }}
          >
            <LinearGradient
              colors={colors.gradientElevated}
              start={{ x: 0, y: 0 }}
              end={{ x: 0, y: 1 }}
              style={{ padding: 16 }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
                <Text style={{ color: colors.textPrimary, fontFamily: 'Inter-SemiBold', fontSize: 16 }}>Your Trust Profile</Text>
                <TrustBadge tier={profile.trust_tier} score={profile.trust_score} showScore size="sm" />
              </View>
              <View style={{ flexDirection: 'row', gap: 24 }}>
                <View>
                  <Text style={{ color: colors.textMuted, fontSize: 11 }}>Completions</Text>
                  <Text style={{ color: colors.textPrimary, fontFamily: 'Inter-Bold', fontSize: 22 }}>{profile.total_completions}</Text>
                </View>
                <View>
                  <Text style={{ color: colors.textMuted, fontSize: 11 }}>Rate</Text>
                  <Text style={{ color: colors.textPrimary, fontFamily: 'Inter-Bold', fontSize: 22 }}>
                    {Math.round(profile.completion_rate * 100)}%
                  </Text>
                </View>
                <View>
                  <Text style={{ color: colors.textMuted, fontSize: 11 }}>Avg Response</Text>
                  <Text style={{ color: colors.textPrimary, fontFamily: 'Inter-Bold', fontSize: 22 }}>
                    {(profile.response_time_median_hours ?? 0).toFixed(1)}h
                  </Text>
                </View>
              </View>
            </LinearGradient>
          </View>
        </View>
      )}

      {/* Circle of Trust */}
      <View style={{ paddingHorizontal: 20, gap: 12, paddingBottom: 16 }}>
        {showStartedBanner && (
          <View
            accessibilityRole="alert"
            style={{
              flexDirection: 'row',
              alignItems: 'flex-start',
              backgroundColor: 'rgba(16,185,129,0.10)',
              borderWidth: 1,
              borderColor: 'rgba(16,185,129,0.35)',
              borderRadius: 16,
              padding: 14,
            }}
          >
            <Text style={{ fontSize: 22, marginRight: 10 }} accessibilityElementsHidden importantForAccessibility="no">🎉</Text>
            <View style={{ flex: 1 }}>
              <Text style={{ color: colors.textPrimary, fontFamily: 'Inter-SemiBold', fontSize: 15 }}>Your circle is started</Text>
              <Text style={{ color: colors.textSecondary, fontSize: 13, marginTop: 2, lineHeight: 18 }}>
                We'll show you here as people join. You can nudge anyone who hasn't joined after a day.
              </Text>
            </View>
            <TouchableOpacity onPress={() => setShowStartedBanner(false)} hitSlop={12} accessibilityRole="button" accessibilityLabel="Dismiss">
              <Text style={{ color: colors.textMuted, fontSize: 16 }}>✕</Text>
            </TouchableOpacity>
          </View>
        )}
        <CircleRequestsCard />
        <CircleOfTrustCard
          invites={invites}
          onAddSomeone={goAddSomeone}
          onNudge={handleNudge}
          onInvite={(invite) => goSendInvites([invite.id])}
          onRemove={(invite) => void handleRemove(invite)}
        />
        {!checklistDone && <SetupChecklist items={checklist} />}
      </View>

      {/* Section header */}
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingBottom: 12 }}>
        <Text accessibilityRole="header" style={{ flexShrink: 1, color: colors.textPrimary, fontFamily: 'SpaceGrotesk-Bold', fontSize: 18 }}>Circle Feed</Text>
        <TextLink label="Filter" size="sm" onPress={() => Alert.alert('Coming soon', 'Feed filters are on the way.')} />
      </View>
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <FlatList
        data={feedItems}
        keyExtractor={(item, index) =>
          item.type === 'shout' ? item.shout.id : `divider-${index}`
        }
        renderItem={({ item }) => {
          if (item.type === 'divider') {
            return (
              <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, marginBottom: 12, marginTop: 4 }}>
                <View style={{ flex: 1, height: 1, backgroundColor: colors.border }} />
                <Text style={{ color: colors.textMuted, fontSize: 11, fontFamily: 'Inter-SemiBold', textTransform: 'uppercase', letterSpacing: 1, marginHorizontal: 12 }}>
                  {item.label}
                </Text>
                <View style={{ flex: 1, height: 1, backgroundColor: colors.border }} />
              </View>
            );
          }
          {
            const cardDegree = item.shout.match_degree ?? 1;
            // 2nd-degree cards get a very subtle tint so they're distinguishable
            // from direct-circle cards without shouting for attention.
            const secondDegreeTint =
              cardDegree === 2
                ? { backgroundColor: 'rgba(79,110,247,0.04)', borderRadius: 16 }
                : null;
            return (
              <View style={[{ paddingHorizontal: 20, marginBottom: 12 }, secondDegreeTint]}>
                <ShoutCard
                  shout={item.shout}
                  onPress={handleShoutPress}
                  isOwner={item.shout.author_id === profile?.id}
                  isMatched={item.shout.matched_user_ids?.includes(profile?.id ?? '')}
                  matchDegree={item.shout.match_degree}
                  onDelete={handleDeleteShout}
                  onAccept={(shoutId) =>
                    router.push({ pathname: '/(app)/shout/[id]', params: { id: shoutId } })
                  }
                  onOpenChat={(shoutId) =>
                    router.push({ pathname: '/(app)/chat', params: { shoutId } })
                  }
                  index={item.index}
                />
              </View>
            );
          }
        }}
        ListHeaderComponent={ListHeader}
        ListEmptyComponent={
          isFetching ? (
            <LoadingSpinner label="Loading your feed…" />
          ) : (
            <EmptyState
              emoji="📭"
              title="Your circle is quiet"
              subtitle="When your connections post shout-outs, they'll appear here. Be the first — post a need!"
              actionLabel="Broadcast"
              onAction={() => router.push('/(app)/shout')}
            />
          )
        }
        refreshControl={
          <RefreshControl
            refreshing={isFetching}
            onRefresh={() => {
              void refreshFeed();
              void refreshCircle();
              void refreshCircleRequests();
            }}
            tintColor="#4F6EF7"
          />
        }
        contentContainerStyle={{ paddingBottom: 100 + insets.bottom }}
        showsVerticalScrollIndicator={false}
      />

      {/* Frosted glass floating header — covers full area from top of screen */}
      <View
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          height: headerHeight,
          overflow: 'hidden',
        }}
      >
        <BlurView intensity={20} tint="dark" style={{ flex: 1 }}>
          <View
            style={{
              flex: 1,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              paddingTop: insets.top,
              paddingHorizontal: 20,
              paddingBottom: 12,
              borderBottomWidth: 1,
              borderBottomColor: colors.borderGlass,
            }}
          >
            <Animated.View style={{ opacity: greetingFade, alignItems: 'center' }}>
              <Logo variant="compact" size="sm" />
            </Animated.View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              {profile && <KonnectPointsBadge points={profile.konnect_points} size="sm" />}
              <TouchableOpacity onPress={() => router.push('/(app)/profile')} style={{ alignItems: 'center' }}>
                <Avatar
                  name={profile?.full_name ?? 'User'}
                  avatarUrl={profile?.avatar_url}
                  trustTier={profile?.trust_tier ?? 'Member'}
                  size="sm"
                  showTierRing
                />
                <Text style={{ color: colors.textMuted, fontSize: 11, fontFamily: 'Inter-Medium', marginTop: 2 }}>
                  {profile?.full_name?.split(' ')[0] ?? ''}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </BlurView>
      </View>

      {/* Konnect FAB — brand blue fill, white bubbles (MyKonnect logo) */}
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel="New shout-out"
        style={{
          position: 'absolute',
          bottom: 96,
          right: 20,
          width: 64,
          height: 64,
          borderRadius: 32,
          backgroundColor: LOGO_COLORS.light.left,
          alignItems: 'center',
          justifyContent: 'center',
          shadowColor: LOGO_COLORS.light.left,
          shadowOffset: { width: 0, height: 6 },
          shadowOpacity: 0.35,
          shadowRadius: 16,
          elevation: 10,
        }}
        onPress={() => router.push('/(app)/shout')}
        activeOpacity={0.85}
      >
        <ShoutIcon size={34} color={brand.white} />
      </TouchableOpacity>
    </View>
  );
}
