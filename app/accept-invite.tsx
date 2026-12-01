import { useCallback, useEffect, useState } from 'react';
import { View, Text, Alert } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Button } from '../src/components/Button';
import { Input } from '../src/components/Input';
import { Avatar } from '../src/components/Avatar';
import { LoadingSpinner } from '../src/components/LoadingSpinner';
import { OnboardingScreen, ErrorBanner, TextLink } from '../src/components/OnboardingScreen';
import { useSession } from '../src/hooks/useSession';
import { useAuth } from '../src/hooks';
import { useTheme } from '../src/hooks/useTheme';
import { supabase } from '../src/lib/supabase';
import { parseInviteInput, type ParsedInvite } from '../src/lib/circleInvites';
import { useCircleStore } from '../src/store/circleStore';

interface Preview {
  kind: 'token' | 'code';
  inviter_name: string;
  inviter_avatar_url: string | null;
  invitee_name: string | null;
  invitee_email: string | null;
  status: string;
}

/**
 * "Accept invite". Reached from:
 *   • an invite link  → /invite/<token>  → here with ?t=<token>
 *   • Welcome → "I was invited by someone" (paste link or code)
 * Signed-out users continue to sign-up with the invite attached; signed-in
 * users accept straight away.
 */
export default function AcceptInviteScreen() {
  const { t } = useLocalSearchParams<{ t?: string }>();
  const { colors } = useTheme();
  const { isAuthenticated, isInitialized } = useSession();
  const { refreshProfile } = useAuth();
  const setPendingInvite = useCircleStore((s) => s.setPendingInvite);

  const [input, setInput] = useState(t ?? '');
  const [parsed, setParsed] = useState<ParsedInvite | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const lookUp = useCallback(async (raw: string) => {
    const p = parseInviteInput(raw);
    if (!p) {
      setError('That doesn\'t look like a MyKonnect invite link or code.');
      return;
    }
    setError(null);
    setIsLoading(true);
    const { data, error: rpcError } = await supabase.rpc('get_circle_invite_preview', { p_token: p.value });
    setIsLoading(false);
    const row = (data as Preview[] | null)?.[0];
    if (rpcError || !row) {
      setError('We couldn\'t find that invite. Ask your friend to send it again.');
      return;
    }
    setParsed(p);
    setPreview(row);
  }, []);

  useEffect(() => {
    if (t) void lookUp(t);
  }, [t, lookUp]);

  function continueToSignUp() {
    if (!parsed || !preview) return;
    setPendingInvite({
      kind: parsed.kind,
      value: parsed.value,
      inviterName: preview.inviter_name,
      inviteeName: preview.invitee_name,
      inviteeEmail: preview.invitee_email,
    });
    router.push('/(auth)/sign-up');
  }

  async function acceptAsExistingUser() {
    if (!parsed) return;
    setIsLoading(true);
    const { data, error: rpcError } = await supabase.rpc('accept_circle_invite', { p_token: parsed.value });
    setIsLoading(false);
    if (rpcError) {
      setError(
        /own invite/.test(rpcError.message)
          ? 'This is your own invite link — share it with someone else.'
          : 'This invite has already been used or is no longer valid.',
      );
      return;
    }
    await refreshProfile();
    Alert.alert('You\'re connected', `You're now in ${String(data ?? 'their')}'s Circle of Trust.`);
    router.replace('/(app)');
  }

  if (!isInitialized || (t && isLoading && !preview)) {
    return (
      <OnboardingScreen>
        <LoadingSpinner label="Opening your invite…" />
      </OnboardingScreen>
    );
  }

  const alreadyJoined = preview?.status === 'joined';

  return (
    <OnboardingScreen
      showBack
      onBack={() => (router.canGoBack() ? router.back() : router.replace('/(auth)/welcome'))}
      footer={
        preview ? (
          alreadyJoined ? (
            <Button
              label={isAuthenticated ? 'Go to MyKonnect' : 'Sign in'}
              onPress={() => router.replace(isAuthenticated ? '/(app)' : '/(auth)/login')}
              fullWidth
              size="lg"
            />
          ) : (
            <>
              <Button
                label={isAuthenticated ? 'Accept invite' : 'Accept & create account'}
                onPress={isAuthenticated ? acceptAsExistingUser : continueToSignUp}
                isLoading={isLoading}
                fullWidth
                size="lg"
              />
              <TextLink
                label="Use a different invite"
                onPress={() => {
                  setPreview(null);
                  setParsed(null);
                  setInput('');
                }}
              />
            </>
          )
        ) : (
          <Button label="Continue" onPress={() => lookUp(input)} isLoading={isLoading} fullWidth size="lg" />
        )
      }
    >
      {error && <ErrorBanner message={error} />}

      {preview ? (
        <View style={{ alignItems: 'center', marginTop: 24 }}>
          <Avatar name={preview.inviter_name} avatarUrl={preview.inviter_avatar_url} size="xl" />
          <Text
            accessibilityRole="header"
            style={{ color: colors.textPrimary, fontSize: 24, fontFamily: 'SpaceGrotesk-Bold', textAlign: 'center', marginTop: 20 }}
          >
            {alreadyJoined
              ? 'This invite has already been accepted'
              : `${preview.inviter_name} added you to their Circle of Trust`}
          </Text>
          <Text style={{ color: colors.textSecondary, fontSize: 15, lineHeight: 22, textAlign: 'center', marginTop: 12 }}>
            {alreadyJoined
              ? 'If that was you, sign in to pick up where you left off.'
              : 'Your Circle of Trust is the small group of people you\'d vouch for. Join to connect with ' +
                `${preview.inviter_name.split(' ')[0]} and get help through people you both trust.`}
          </Text>
        </View>
      ) : (
        <>
          <Text accessibilityRole="header" style={{ color: colors.textPrimary, fontSize: 26, fontFamily: 'SpaceGrotesk-Bold', marginBottom: 8 }}>
            Accept your invite
          </Text>
          <Text style={{ color: colors.textSecondary, fontSize: 15, lineHeight: 22, marginBottom: 24 }}>
            Open the invite link from your email, or paste it (or the 8-character invite code) here.
          </Text>
          <Input
            label="Invite link or code"
            value={input}
            onChangeText={setInput}
            placeholder="Paste link or code"
            autoCapitalize="none"
            autoCorrect={false}
            onSubmitEditing={() => lookUp(input)}
          />
        </>
      )}
    </OnboardingScreen>
  );
}
