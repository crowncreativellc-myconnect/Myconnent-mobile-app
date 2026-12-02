import { useState } from 'react';
import { View, Text, Alert } from 'react-native';
import { Avatar } from './Avatar';
import { Button } from './Button';
import { useTheme } from '../hooks/useTheme';
import { useCircleRequests, type CircleRequest } from '../hooks/useCircleRequests';

interface Props {
  /** Called after a request is accepted (e.g. to reload connections). */
  onAccepted?: (request: CircleRequest) => void;
}

function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] || name;
}

/**
 * "X added you to their Circle of Trust" with Accept / Not now.
 * Renders nothing when there are no requests.
 */
export function CircleRequestsCard({ onAccepted }: Props) {
  const { colors } = useTheme();
  const { requests, accept, dismiss } = useCircleRequests();
  const [busyId, setBusyId] = useState<string | null>(null);

  if (requests.length === 0) return null;

  const handleAccept = async (r: CircleRequest) => {
    setBusyId(r.invite_id);
    const { error } = await accept(r);
    setBusyId(null);
    if (error) {
      Alert.alert('Couldn\'t accept', error);
      return;
    }
    onAccepted?.(r);
    Alert.alert('You\'re connected', `You're now in ${firstName(r.inviter_name)}'s Circle of Trust.`);
  };

  const handleDismiss = async (r: CircleRequest) => {
    setBusyId(r.invite_id);
    const { error } = await dismiss(r);
    setBusyId(null);
    if (error) Alert.alert('Something went wrong', error);
  };

  return (
    <View
      accessibilityRole="summary"
      style={{
        backgroundColor: colors.accentSoft,
        borderWidth: 1,
        borderColor: colors.accentBorder,
        borderRadius: 16,
        padding: 14,
        marginBottom: 16,
      }}
    >
      <Text style={{ color: colors.accentText, fontSize: 12, fontFamily: 'Inter-SemiBold', textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: 10 }}>
        {requests.length === 1 ? 'New circle request' : `${requests.length} circle requests`}
      </Text>

      {requests.map((r, i) => (
        <View
          key={r.invite_id}
          style={{
            paddingTop: i === 0 ? 0 : 12,
            marginTop: i === 0 ? 0 : 12,
            borderTopWidth: i === 0 ? 0 : 1,
            borderTopColor: colors.border,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Avatar name={r.inviter_name} avatarUrl={r.inviter_avatar_url} trustTier={r.inviter_trust_tier ?? undefined} size="md" />
            <View style={{ flex: 1, marginLeft: 12 }}>
              <Text style={{ color: colors.textPrimary, fontSize: 15, lineHeight: 21 }}>
                <Text style={{ fontFamily: 'Inter-SemiBold' }}>{r.inviter_name}</Text> added you to their Circle of Trust
              </Text>
              {!!r.inviter_headline && (
                <Text numberOfLines={1} style={{ color: colors.textSecondary, fontSize: 13, marginTop: 2 }}>
                  {r.inviter_headline}
                </Text>
              )}
            </View>
          </View>
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
            <View style={{ flex: 1 }}>
              <Button
                label="Accept"
                size="sm"
                fullWidth
                isLoading={busyId === r.invite_id}
                disabled={busyId !== null}
                onPress={() => void handleAccept(r)}
                accessibilityLabel={`Accept ${r.inviter_name}'s circle request`}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Button
                label="Not now"
                size="sm"
                variant="secondary"
                fullWidth
                disabled={busyId !== null}
                onPress={() => void handleDismiss(r)}
                accessibilityLabel={`Not now for ${r.inviter_name}'s circle request`}
              />
            </View>
          </View>
        </View>
      ))}

      <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 12, lineHeight: 17 }}>
        "Not now" just hides it. They won't be told.
      </Text>
    </View>
  );
}
