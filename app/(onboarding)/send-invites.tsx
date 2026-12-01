import { useMemo, useState } from 'react';
import { View, Text, Share, Alert } from 'react-native';
import { Button } from '../../src/components/Button';
import { Input } from '../../src/components/Input';
import { StepProgress } from '../../src/components/StepProgress';
import { OnboardingScreen, ErrorBanner, TextLink } from '../../src/components/OnboardingScreen';
import { useTheme } from '../../src/hooks/useTheme';
import { useSession } from '../../src/hooks/useSession';
import { useCircle, personalInviteLink } from '../../src/hooks/useCircle';
import { useFinishOnboarding } from '../../src/hooks/useFinishOnboarding';
import { useCircleStore } from '../../src/store/circleStore';
import {
  DEFAULT_INVITE_MESSAGE,
  INVITE_LINK_PLACEHOLDER,
  MAX_INVITE_MESSAGE_LENGTH,
  validateInviteMessage,
} from '../../src/lib/circleInvites';

// Screen 5: editable invite message, sent by email from our server — only
// when the user taps "Send N invites".
export default function SendInvitesScreen() {
  const { colors } = useTheme();
  const { profile } = useSession();
  const { invites, sendInvites } = useCircle();
  const { isFirstRun, finish } = useFinishOnboarding();
  const idsToSend = useCircleStore((s) => s.idsToSend);

  const [message, setMessage] = useState(DEFAULT_INVITE_MESSAGE);
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const recipients = useMemo(
    () => invites.filter((i) => idsToSend.includes(i.id) && i.status === 'draft'),
    [invites, idsToSend],
  );
  const n = recipients.length;

  async function handleSend() {
    const problem = validateInviteMessage(message);
    if (problem) {
      setError(problem);
      return;
    }
    setError(null);
    setIsSending(true);
    const result = await sendInvites(recipients.map((r) => r.id), message);
    setIsSending(false);

    if (result.error || !result.data) {
      setError(result.error?.message ?? 'Something went wrong sending your invites.');
      return;
    }
    const { sent, failed } = result.data;
    if (sent.length === 0) {
      setError(
        failed.length > 0
          ? 'We couldn\'t send your invites. Check your connection and try again.'
          : 'These invites were already sent.',
      );
      return;
    }
    const sentNames = recipients.filter((r) => sent.includes(r.id)).map((r) => r.invitee_name);
    const sentLine =
      sentNames.length > 0 && sentNames.length <= 3
        ? `We emailed ${sentNames.join(', ')}.`
        : `We emailed ${sent.length} ${sent.length === 1 ? 'person' : 'people'}.`;
    const nudgeLine =
      'You\'ll see them in your Circle of Trust on Home. If someone hasn\'t joined after a day, tap Nudge to send a friendly reminder.';
    const goHome = () => void finish({ circleStarted: isFirstRun });

    if (failed.length > 0) {
      const names = recipients.filter((r) => failed.some((f) => f.id === r.id)).map((r) => r.invitee_name);
      Alert.alert(
        `${sent.length} ${sent.length === 1 ? 'invite' : 'invites'} sent`,
        `${sentLine} We couldn't email ${names.join(', ')}. They're still in your circle, and you can invite them from Home.`,
        [{ text: 'Done', onPress: goHome }],
        { cancelable: false },
      );
      return;
    }
    Alert.alert(
      sent.length === 1 ? 'Invite sent ✓' : 'Invites sent ✓',
      `${sentLine} ${nudgeLine}`,
      [{ text: 'Done', onPress: goHome }],
      { cancelable: false },
    );
  }

  async function handleShareLink() {
    if (!profile?.invite_code) {
      setError('Your invite link isn\'t ready yet. Try again in a moment.');
      return;
    }
    const link = personalInviteLink(profile.invite_code);
    try {
      const res = await Share.share({ message: message.split(INVITE_LINK_PLACEHOLDER).join(link) });
      if (res.action === Share.sharedAction) void finish({ circleStarted: isFirstRun });
    } catch {
      setError('Could not open the share sheet.');
    }
  }

  return (
    <OnboardingScreen
      showBack
      footer={
        <>
          <Button
            label={n === 0 ? 'Nothing to send' : `Send ${n} ${n === 1 ? 'invite' : 'invites'}`}
            onPress={handleSend}
            isLoading={isSending}
            disabled={n === 0}
            fullWidth
            size="lg"
          />
          <Button
            label="Share invite link instead"
            variant="secondary"
            onPress={handleShareLink}
            disabled={isSending}
            fullWidth
          />
          <TextLink label="Skip for now" onPress={() => void finish({ circleStarted: false })} disabled={isSending} />
        </>
      }
    >
      {isFirstRun && <StepProgress step={3} total={3} />}
      <Text accessibilityRole="header" style={{ color: colors.textPrimary, fontSize: 26, fontFamily: 'SpaceGrotesk-Bold', marginBottom: 8 }}>
        Send your invites
      </Text>
      <Text style={{ color: colors.textSecondary, fontSize: 15, lineHeight: 22, marginBottom: 20 }}>
        We'll email each person their own invite link. Nothing is sent until you tap Send.
      </Text>

      {error && <ErrorBanner message={error} />}

      <Text style={{ color: colors.textSecondary, fontSize: 13, fontFamily: 'Inter-SemiBold', marginBottom: 8 }}>
        To
      </Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 20 }}>
        {recipients.map((r) => (
          <View
            key={r.id}
            style={{
              paddingHorizontal: 12,
              paddingVertical: 6,
              borderRadius: 12,
              backgroundColor: colors.glassSurface,
              borderWidth: 1,
              borderColor: colors.border,
            }}
          >
            <Text style={{ color: colors.textPrimary, fontSize: 14 }}>{r.invitee_name}</Text>
            <Text style={{ color: colors.textMuted, fontSize: 11 }}>{r.invitee_email}</Text>
          </View>
        ))}
      </View>

      <Input
        label="Message"
        value={message}
        onChangeText={setMessage}
        multiline
        maxLength={MAX_INVITE_MESSAGE_LENGTH}
        textAlignVertical="top"
        inputClassName="min-h-[120px]"
        accessibilityHint={`${INVITE_LINK_PLACEHOLDER} is replaced with each person's personal link`}
      />
      <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 8, lineHeight: 18 }}>
        "{INVITE_LINK_PLACEHOLDER}" becomes each person's personal link. If you remove it, we'll add the link at the end.
      </Text>
    </OnboardingScreen>
  );
}
