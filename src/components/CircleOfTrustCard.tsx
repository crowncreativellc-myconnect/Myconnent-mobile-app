import { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, ActivityIndicator, Alert } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Avatar } from './Avatar';
import { Button } from './Button';
import { fonts } from '../theme';
import { useTheme } from '../hooks/useTheme';
import {
  describeInviteStatus,
  getCircleProgress,
  getNudgeButtonState,
  type CircleInvite,
} from '../lib/circleInvites';

interface CircleOfTrustCardProps {
  invites: CircleInvite[];
  onAddSomeone: () => void;
  onNudge: (invite: CircleInvite) => Promise<void>;
  onInvite: (invite: CircleInvite) => void;
  onRemove: (invite: CircleInvite) => void;
}

/** Home card: progress, each person's status, Nudge / Invite actions. */
export function CircleOfTrustCard({ invites, onAddSomeone, onNudge, onInvite, onRemove }: CircleOfTrustCardProps) {
  const { colors } = useTheme();
  const [now, setNow] = useState(() => new Date());
  const [busyId, setBusyId] = useState<string | null>(null);
  const progress = getCircleProgress(invites);

  // Keep "Invited 3h ago" / "Nudged 1h ago" fresh.
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(t);
  }, []);

  async function handleNudge(invite: CircleInvite) {
    setBusyId(invite.id);
    try {
      await onNudge(invite);
    } finally {
      setBusyId(null);
      setNow(new Date());
    }
  }

  function confirmRemove(invite: CircleInvite) {
    Alert.alert(`Remove ${invite.invitee_name}?`, 'They won\'t be told. You can add them back anytime.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => onRemove(invite) },
    ]);
  }

  const pct = progress.target > 0 ? progress.joined / progress.target : 0;

  return (
    <View
      style={{
        borderRadius: 20,
        overflow: 'hidden',
        borderWidth: 1,
        borderColor: colors.border,
      }}
    >
      <LinearGradient colors={colors.gradientCard} start={{ x: 0, y: 0 }} end={{ x: 0, y: 1 }} style={{ padding: 16 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 10 }}>
          <Text accessibilityRole="header" style={{ flexShrink: 1, color: colors.textPrimary, fontFamily: fonts.heading, fontSize: 18 }}>
            Your Circle of Trust
          </Text>
          <Text style={{ color: colors.textSecondary, fontSize: 13, fontFamily: 'Inter-Medium' }}>{progress.joinedLabel}</Text>
        </View>

        <View
          accessibilityRole="progressbar"
          accessibilityLabel={progress.joinedLabel}
          accessibilityValue={{ min: 0, max: progress.target, now: progress.joined }}
          style={{ height: 6, borderRadius: 3, backgroundColor: colors.border, overflow: 'hidden', marginBottom: 14 }}
        >
          <View style={{ width: `${Math.round(pct * 100)}%`, height: '100%', backgroundColor: colors.buttonPrimaryFill, borderRadius: 3 }} />
        </View>

        {progress.needsMorePeople && (
          <TouchableOpacity
            onPress={onAddSomeone}
            accessibilityRole="button"
            style={{
              backgroundColor: 'rgba(79,110,247,0.08)',
              borderWidth: 1,
              borderColor: 'rgba(79,110,247,0.25)',
              borderRadius: 14,
              padding: 12,
              marginBottom: 12,
            }}
          >
            <Text style={{ color: colors.textPrimary, fontSize: 14, fontFamily: 'Inter-SemiBold' }}>Finish your circle</Text>
            <Text style={{ color: colors.textSecondary, fontSize: 13, marginTop: 2 }}>
              Add {progress.peopleStillNeeded} more {progress.peopleStillNeeded === 1 ? 'person' : 'people'} to get the most out of MyKonnect.
            </Text>
          </TouchableOpacity>
        )}

        {invites.map((invite) => {
          const nudge = getNudgeButtonState(invite, now);
          const joined = invite.status === 'joined';
          return (
            <TouchableOpacity
              key={invite.id}
              onLongPress={() => confirmRemove(invite)}
              delayLongPress={400}
              activeOpacity={0.8}
              accessibilityHint="Long press to remove from your circle"
              accessibilityActions={[{ name: 'remove', label: 'Remove from circle' }]}
              onAccessibilityAction={(e) => e.nativeEvent.actionName === 'remove' && confirmRemove(invite)}
              style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 8 }}
            >
              <Avatar name={invite.invitee_name} size="sm" />
              <View style={{ flex: 1, marginLeft: 12 }}>
                <Text style={{ color: colors.textPrimary, fontSize: 15, fontFamily: 'Inter-Medium' }} numberOfLines={1}>
                  {invite.invitee_name}
                </Text>
                <Text style={{ color: joined ? '#10B981' : colors.textMuted, fontSize: 12, fontFamily: joined ? 'Inter-SemiBold' : 'Inter' }}>
                  {joined ? '✓ Joined' : describeInviteStatus(invite, now)}
                </Text>
              </View>
              {invite.status === 'draft' && (
                <Button label="Invite" size="sm" onPress={() => onInvite(invite)} />
              )}
              {nudge &&
                (busyId === invite.id ? (
                  <ActivityIndicator color={colors.link} style={{ width: 72 }} />
                ) : (
                  <Button
                    label={nudge.label}
                    size="sm"
                    variant={nudge.enabled ? 'primary' : 'secondary'}
                    onPress={() => void handleNudge(invite)}
                    disabled={!nudge.enabled}
                  />
                ))}
            </TouchableOpacity>
          );
        })}

        <View style={{ marginTop: 8 }}>
          <Button label="+ Add someone" variant="secondary" size="md" onPress={onAddSomeone} fullWidth />
        </View>
      </LinearGradient>
    </View>
  );
}
