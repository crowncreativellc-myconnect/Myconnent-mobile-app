import { useMemo, useState } from 'react';
import { View, Text, Share, Alert, TouchableOpacity } from 'react-native';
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
  inviteContactLabel,
  validateInviteMessage,
  type CircleInvite,
} from '../../src/lib/circleInvites';

type Method = 'text' | 'email';

function namesLine(people: CircleInvite[]): string {
  const names = people.map((p) => p.invitee_name);
  return names.length <= 3 ? names.join(', ') : `${names.length} people`;
}

// Screen 5: editable invite message. Sent only when the user taps Send:
// texted from their own phone (one Messages composer per person) or emailed
// from our server. People with only a phone are always texted, and people
// with only an email are always emailed.
export default function SendInvitesScreen() {
  const { colors } = useTheme();
  const { profile } = useSession();
  const { invites, sendInvites, textInvites } = useCircle();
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
  const anyPhone = recipients.some((r) => r.invitee_phone);
  const anyEmail = recipients.some((r) => r.invitee_email);
  const [method, setMethod] = useState<Method>(anyPhone ? 'text' : 'email');

  // Who goes which way, given the chosen method and what we have for each person.
  const byText = (r: CircleInvite) => !!r.invitee_phone && (method === 'text' || !r.invitee_email);
  const textGroup = recipients.filter(byText);
  const emailGroup = recipients.filter((r) => !byText(r));

  async function handleSend() {
    const problem = validateInviteMessage(message);
    if (problem) {
      setError(problem);
      return;
    }
    setError(null);
    setIsSending(true);

    const emailed: CircleInvite[] = [];
    const emailFailed: CircleInvite[] = [];
    const texted: CircleInvite[] = [];
    const notTexted: CircleInvite[] = [];
    const problems: string[] = [];

    // Emails first: they go out instantly, then the Messages composers open.
    if (emailGroup.length > 0) {
      const result = await sendInvites(emailGroup.map((r) => r.id), message);
      if (result.error || !result.data) {
        problems.push(result.error?.message ?? 'Something went wrong sending your emails.');
        emailFailed.push(...emailGroup);
      } else {
        emailed.push(...emailGroup.filter((r) => result.data!.sent.includes(r.id)));
        emailFailed.push(...emailGroup.filter((r) => result.data!.failed.some((f) => f.id === r.id)));
      }
    }

    if (textGroup.length > 0) {
      const result = await textInvites(textGroup, message);
      if (result.error || !result.data) {
        problems.push(result.error?.message ?? 'Something went wrong opening Messages.');
        notTexted.push(...textGroup);
      } else {
        texted.push(...textGroup.filter((r) => result.data!.texted.includes(r.id)));
        notTexted.push(...textGroup.filter((r) => result.data!.cancelled.includes(r.id)));
      }
    }
    setIsSending(false);

    const done = emailed.length + texted.length;
    if (done === 0) {
      setError(problems[0] ?? 'No invites were sent. Nothing is lost — try again when you\'re ready.');
      return;
    }

    const lines: string[] = [];
    if (texted.length) lines.push(`You texted ${namesLine(texted)}.`);
    if (emailed.length) lines.push(`We emailed ${namesLine(emailed)}.`);
    if (notTexted.length) lines.push(`${namesLine(notTexted)} ${notTexted.length === 1 ? 'wasn\'t' : 'weren\'t'} texted.`);
    if (emailFailed.length) lines.push(`We couldn't email ${namesLine(emailFailed)}.`);
    if (notTexted.length || emailFailed.length) {
      lines.push('They\'re still in your circle, and you can invite them from Home.');
    } else {
      lines.push('You\'ll see them in your Circle of Trust on Home. If someone hasn\'t joined after a day, tap Nudge to send a friendly reminder.');
    }

    Alert.alert(
      done === 1 ? 'Invite sent ✓' : `${done} invites sent ✓`,
      lines.join(' '),
      [{ text: 'Done', onPress: () => void finish({ circleStarted: isFirstRun }) }],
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
        {textGroup.length > 0
          ? 'Each person gets their own invite link. We\'ll open Messages for each person in turn, and you tap Send. Texts come from your number.'
          : 'We\'ll email each person their own invite link. Nothing is sent until you tap Send.'}
      </Text>

      {anyPhone && anyEmail && (
        <View
          accessibilityRole="radiogroup"
          style={{ flexDirection: 'row', backgroundColor: colors.bgCard, borderWidth: 1, borderColor: colors.border, borderRadius: 14, padding: 4, marginBottom: 20 }}
        >
          {([
            ['text', '💬  Text from my phone'],
            ['email', '✉️  Email from MyKonnect'],
          ] as const).map(([value, label]) => {
            const active = method === value;
            return (
              <TouchableOpacity
                key={value}
                onPress={() => setMethod(value)}
                disabled={isSending}
                accessibilityRole="radio"
                accessibilityState={{ selected: active }}
                style={{
                  flex: 1,
                  paddingVertical: 10,
                  borderRadius: 10,
                  alignItems: 'center',
                  backgroundColor: active ? colors.buttonPrimaryFill : 'transparent',
                }}
              >
                <Text style={{ color: active ? colors.buttonPrimaryText : colors.textSecondary, fontSize: 13, fontFamily: 'Inter-SemiBold' }}>
                  {label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      )}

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
            <Text style={{ color: colors.textPrimary, fontSize: 14 }}>
              {byText(r) ? '💬 ' : '✉️ '}
              {r.invitee_name}
            </Text>
            <Text style={{ color: colors.textMuted, fontSize: 11 }}>
              {byText(r) ? r.invitee_phone : r.invitee_email ?? inviteContactLabel(r)}
            </Text>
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
