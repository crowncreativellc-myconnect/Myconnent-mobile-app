import { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  Alert,
} from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Avatar } from '../../../src/components/Avatar';
import { Card } from '../../../src/components/Card';
import { TrustBadge } from '../../../src/components/TrustBadge';
import { TrustPathCard } from '../../../src/components/TrustPathCard';
import { Button } from '../../../src/components/Button';
import { LoadingSpinner } from '../../../src/components/LoadingSpinner';
import { db, supabase, invokeEdgeFunction, PUBLIC_PROFILE_COLUMNS } from '../../../src/lib/supabase';
import { useSession } from '../../../src/hooks/useSession';
import { useTrustScores } from '../../../src/hooks/useVisibleTrustScores';
import { useShoutStore } from '../../../src/store/shoutStore';
import {
  formatRelativeTime,
  formatSkillTag,
  URGENCY_LABELS,
  URGENCY_COLORS,
} from '../../../src/utils';
import type { ShoutOut, UserProfile } from '../../../src/types';
import { TextLink } from '../../../src/components/TextLink';
import { useTheme } from '../../../src/hooks/useTheme';

const STATUS_LABELS: Record<string, string> = {
  active: 'Open',
  accepted: 'Accepted',
  completed: 'Completed',
  cancelled: 'Cancelled',
  matching: 'Matching…',
  parsing: 'Parsing…',
  draft: 'Draft',
};

const STATUS_COLORS: Record<string, string> = {
  active: '#10B981',
  accepted: '#4F6EF7',
  completed: '#7C3AED',
  cancelled: '#EF4444',
  matching: '#F59E0B',
  parsing: '#F59E0B',
  draft: '#94A3B8',
};

// Darker shades for light mode: the bright ones above are under 3:1 on white.
const STATUS_COLORS_LIGHT: Record<string, string> = {
  active: '#047857',
  accepted: '#2F5BB7',
  completed: '#6D28D9',
  cancelled: '#B91C1C',
  matching: '#B45309',
  parsing: '#B45309',
  draft: '#64748B',
};

const URGENCY_COLORS_LIGHT: Record<string, string> = {
  routine: '#047857',
  urgent: '#B45309',
  asap: '#B91C1C',
};

const GREEN = { dark: '#10B981', light: '#047857' };
const BLUE = { dark: '#4F6EF7', light: '#2F5BB7' };

export default function ShoutDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { userId } = useSession();
  const { isDark } = useTheme();
  const tone = isDark ? 'dark' : 'light';
  const selectedShout = useShoutStore((s) => s.selectedShout);

  const [shout, setShout] = useState<ShoutOut | null>(
    selectedShout?.id === id ? selectedShout : null,
  );
  const [matchedUsers, setMatchedUsers] = useState<UserProfile[]>([]);
  const [isLoading, setIsLoading] = useState(selectedShout?.id !== id);
  const [isAccepting, setIsAccepting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scoreOf = useTrustScores([shout?.author?.id, ...matchedUsers.map((u) => u.id)]);

  // ─── Fetch Shout ─────────────────────────────────────────────────────────────
  const fetchShout = useCallback(async () => {
    if (!id) return;
    // Already loaded from store — skip network fetch
    if (selectedShout?.id === id) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setError(null);

    try {
      const { data, error: fetchError } = await db
        .shouts()
        .select(`*, author:profiles!shouts_author_id_fkey(${PUBLIC_PROFILE_COLUMNS})`)
        .eq('id', id)
        .single();

      if (fetchError) throw fetchError;

      const fetchedShout = data as ShoutOut;
      setShout(fetchedShout);

      // Fetch matched user profiles if any
      if (fetchedShout.matched_user_ids?.length > 0) {
        const { data: profiles } = await db
          .profiles()
          .select(PUBLIC_PROFILE_COLUMNS)
          .in('id', fetchedShout.matched_user_ids);

        setMatchedUsers((profiles as UserProfile[]) ?? []);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load shout');
    } finally {
      setIsLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void fetchShout();
  }, [fetchShout]);

  // ─── Re-match (author) ─────────────────────────────────────────────────────────
  // Re-parses the request and re-runs matching with the typo-tolerant, AI
  // matcher; anyone newly matched is notified.
  const [isRematching, setIsRematching] = useState(false);
  const handleRematch = async () => {
    if (!shout) return;
    setIsRematching(true);
    const { data, error: fnError } = await invokeEdgeFunction<
      { rematch_shout_id: string },
      { matches?: unknown[] }
    >('parse-shout', { rematch_shout_id: shout.id });
    setIsRematching(false);
    if (fnError) {
      Alert.alert('Couldn\'t search again', 'Please try again in a moment.');
      return;
    }
    await fetchShout();
    const n = data?.matches?.length ?? 0;
    Alert.alert(
      n > 0 ? 'Matches found' : 'No matches yet',
      n > 0
        ? `We found ${n} ${n === 1 ? 'person' : 'people'} in your network who can help and let them know.`
        : 'Nobody in your network lists a matching skill yet. Your circle can still see your shout-out.',
    );
  };

  // ─── Accept Shout ─────────────────────────────────────────────────────────────
  const handleAccept = async () => {
    if (!shout || !userId) return;
    setIsAccepting(true);

    try {
      // Server checks you're matched or in their circle, marks it accepted,
      // opens the chat, and notifies the poster.
      const { error: rpcError } = await supabase.rpc('accept_shout', { p_shout_id: shout.id });
      if (rpcError) throw new Error(/no longer open/i.test(rpcError.message)
        ? 'Someone else already accepted this shout-out.'
        : 'Couldn\'t accept this shout-out. Please try again.');

      setShout((prev) => prev ? { ...prev, status: 'accepted', accepted_by_id: userId } : prev);
      Alert.alert('You\'re on it!', 'We\'ve let them know and opened a private chat.', [
        { text: 'Open Chat', onPress: () => router.push({ pathname: '/(app)/chat', params: { shoutId: shout.id } }) },
      ]);
    } catch (err) {
      Alert.alert('Couldn\'t accept', err instanceof Error ? err.message : 'Failed to accept shout');
    } finally {
      setIsAccepting(false);
    }
  };

  // ─── Loading / Error ──────────────────────────────────────────────────────────
  if (isLoading) {
    return (
      <SafeAreaView className="flex-1 bg-surface items-center justify-center" edges={['top']}>
        <LoadingSpinner label="Loading shout…" />
      </SafeAreaView>
    );
  }

  if (error || !shout) {
    return (
      <SafeAreaView className="flex-1 bg-surface items-center justify-center px-8" edges={['top']}>
        <Text className="text-4xl mb-4">😕</Text>
        <Text className="text-text-primary font-semibold text-lg mb-2 text-center">
          Couldn't load this shout
        </Text>
        <Text className="text-text-secondary text-sm text-center mb-6">{error}</Text>
        <Button label="Go Back" onPress={() => router.back()} variant="ghost" />
      </SafeAreaView>
    );
  }

  const author = shout.author;
  const urgencyColor = isDark
    ? URGENCY_COLORS[shout.urgency]
    : URGENCY_COLORS_LIGHT[shout.urgency] ?? URGENCY_COLORS[shout.urgency];
  const statusColor = (isDark ? STATUS_COLORS : STATUS_COLORS_LIGHT)[shout.status] ?? '#94A3B8';
  const statusLabel = STATUS_LABELS[shout.status] ?? shout.status;
  const isAuthor = userId === shout.author_id;
  // You can only load a shout you're matched to or that's from your circle
  // (database rules), so anyone viewing it who isn't the author may respond.
  const canAccept = shout.status === 'active' && !isAuthor;
  // The helper and the poster both get into the job's chat once accepted.
  const isMyJob =
    !!userId &&
    shout.status === 'accepted' &&
    (shout.accepted_by_id === userId || (isAuthor && !!shout.accepted_by_id));

  return (
    <SafeAreaView className="flex-1 bg-surface" edges={['top']}>
      {/* Header */}
      <View className="flex-row items-center justify-between px-5 pt-4 pb-3 border-b border-surface-border">
        <TextLink label="← Back" accessibilityLabel="Back" align="left" onPress={() => router.back()} />
        <Text className="text-text-primary font-bold text-base">Shout Detail</Text>
        {/* Status chip */}
        <View
          className="rounded-full px-3 py-1"
          style={{ backgroundColor: `${statusColor}22` }}
        >
          <Text className="text-xs font-semibold" style={{ color: statusColor }}>
            {statusLabel}
          </Text>
        </View>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 120 }}
      >
        <View className="px-5 pt-5 gap-y-4">

          {/* Author card */}
          <Card variant="elevated">
            <View className="flex-row items-center">
              {author && (
                <Avatar
                  name={author.full_name}
                  avatarUrl={author.avatar_url}
                  trustTier={author.trust_tier}
                  size="md"
                  showTierRing
                />
              )}
              <View className="flex-1 ml-3">
                <View className="flex-row items-center flex-wrap gap-x-2 mb-0.5">
                  <Text className="text-text-primary font-semibold">
                    {author?.full_name ?? 'Anonymous'}
                  </Text>
                  {author?.trust_tier && (
                    <TrustBadge tier={author.trust_tier} score={scoreOf(author.id) ?? 0} showScore={scoreOf(author.id) != null} size="sm" />
                  )}
                </View>
                <Text className="text-text-muted text-xs">{author?.headline ?? 'Professional'}</Text>
                {author?.location && (
                  <Text className="text-text-muted text-xs mt-0.5">📍 {author.location}</Text>
                )}
              </View>
              <Text className="text-text-muted text-xs self-start">
                {formatRelativeTime(shout.created_at)}
              </Text>
            </View>
          </Card>

          {/* Shout text */}
          <Card variant="bordered">
            <Text className="text-text-muted text-xs font-semibold uppercase tracking-wide mb-2">
              The Ask
            </Text>
            <Text className="text-text-primary text-base leading-relaxed">
              {shout.draft_text}
            </Text>
          </Card>

          {/* 2nd-degree trust path */}
          {shout.second_degree_match?.is_second_degree && (
            <TrustPathCard match={shout.second_degree_match} />
          )}

          {/* Skill tags */}
          {shout.skill_tags.length > 0 && (
            <View>
              <Text className="text-text-secondary text-xs font-semibold uppercase tracking-wide mb-2">
                Skills Needed
              </Text>
              <View className="flex-row flex-wrap gap-2">
                {shout.skill_tags.map((tag) => (
                  <View
                    key={tag}
                    className="bg-brand-primary/10 border border-brand-primary/20 rounded-lg px-3 py-1.5"
                  >
                    <Text className="text-sm font-medium" style={{ color: BLUE[tone] }}>
                      {formatSkillTag(tag)}
                    </Text>
                  </View>
                ))}
              </View>
            </View>
          )}

          {/* Metadata row */}
          <View className="flex-row gap-x-3">
            <Card variant="bordered" className="flex-1 items-center">
              <Text className="text-text-muted text-xs mb-1">Urgency</Text>
              <Text className="font-bold text-sm" style={{ color: urgencyColor }}>
                {URGENCY_LABELS[shout.urgency]}
              </Text>
            </Card>
            <Card variant="bordered" className="flex-1 items-center">
              <Text className="text-text-muted text-xs mb-1">Type</Text>
              <Text className="text-text-primary font-bold text-sm capitalize">
                {shout.complexity.replace('_', ' ')}
              </Text>
            </Card>
            <Card variant="bordered" className="flex-1 items-center">
              <Text className="text-text-muted text-xs mb-1">Format</Text>
              <Text className="text-text-primary font-bold text-sm capitalize">
                {shout.format.replace('_', ' ')}
              </Text>
            </Card>
          </View>

          {/* AI confidence */}
          {shout.ai_confidence != null && (
            <View className="bg-brand-accent/10 border border-brand-accent/20 rounded-2xl px-4 py-3 flex-row items-center justify-between">
              <Text className="text-sm font-semibold" style={{ color: GREEN[tone] }}>AI Parse Confidence</Text>
              <Text className="font-bold" style={{ color: GREEN[tone] }}>
                {Math.round(shout.ai_confidence * 100)}%
              </Text>
            </View>
          )}

          {/* Author: re-run matching on an open shout-out */}
          {isAuthor && shout.status === 'active' && !shout.is_direct && (
            <View style={{ alignItems: 'flex-start' }}>
              <Text className="text-text-secondary text-xs mb-1">
                {matchedUsers.length === 0
                  ? 'Nobody matched yet.'
                  : 'Added skills to your profile network since posting?'}
              </Text>
              <TextLink
                label={isRematching ? 'Finding people…' : 'Find matches again'}
                align="left"
                disabled={isRematching}
                onPress={() => void handleRematch()}
              />
            </View>
          )}

          {/* Matched users */}
          {matchedUsers.length > 0 && (
            <View>
              <Text className="text-text-secondary text-xs font-semibold uppercase tracking-wide mb-2">
                Matched Connections
              </Text>
              <View className="gap-y-2">
                {matchedUsers.map((user) => (
                  <Card key={user.id} variant="bordered">
                    <View className="flex-row items-center">
                      <Avatar
                        name={user.full_name}
                        avatarUrl={user.avatar_url}
                        trustTier={user.trust_tier}
                        size="sm"
                        showTierRing
                      />
                      <View className="flex-1 ml-3">
                        <View className="flex-row items-center gap-x-2">
                          <Text className="text-text-primary font-semibold text-sm">
                            {user.full_name}
                          </Text>
                          <TrustBadge tier={user.trust_tier} size="sm" />
                        </View>
                        <Text className="text-text-muted text-xs mt-0.5">
                          {user.headline ?? 'Professional'}
                        </Text>
                      </View>
                      {scoreOf(user.id) != null && (
                        <View className="items-end">
                          <Text className="text-text-muted text-xs">Score</Text>
                          <Text className="text-text-primary font-bold text-sm">
                            {scoreOf(user.id)}
                          </Text>
                        </View>
                      )}
                    </View>
                  </Card>
                ))}
              </View>
            </View>
          )}

          {/* Accepted by */}
          {shout.status === 'accepted' && shout.accepted_by_id && (
            <View className="bg-brand-primary/10 border border-brand-primary/20 rounded-2xl px-4 py-3">
              <Text className="text-sm font-semibold text-center" style={{ color: BLUE[tone] }}>
                Someone in your circle accepted this shout-out
              </Text>
            </View>
          )}

          {/* Completed */}
          {shout.status === 'completed' && (
            <View className="bg-green-500/10 border border-green-500/20 rounded-2xl px-4 py-3">
              <Text className="text-sm font-semibold text-center" style={{ color: GREEN[tone] }}>
                This shout-out has been completed
              </Text>
            </View>
          )}

        </View>
      </ScrollView>

      {/* Open the chat for a job you've accepted */}
      {isMyJob && (
        <View className="absolute bottom-0 left-0 right-0 px-5 pb-8 pt-4 bg-surface border-t border-surface-border">
          <Button
            label="Open Chat"
            onPress={() => router.push({ pathname: '/(app)/chat', params: { shoutId: shout.id } })}
            fullWidth
            size="lg"
          />
        </View>
      )}

      {/* Accept CTA */}
      {canAccept && (
        <View className="absolute bottom-0 left-0 right-0 px-5 pb-8 pt-4 bg-surface border-t border-surface-border">
          <Button
            label="Respond to This Shout-Out"
            onPress={handleAccept}
            isLoading={isAccepting}
            fullWidth
            size="lg"
          />
        </View>
      )}
    </SafeAreaView>
  );
}
