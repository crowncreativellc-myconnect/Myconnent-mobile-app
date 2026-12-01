import { useEffect, useState } from 'react';
import { View, Text } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { Button } from '../../src/components/Button';
import { Input } from '../../src/components/Input';
import { StepProgress } from '../../src/components/StepProgress';
import { OnboardingScreen, ErrorBanner, TextLink } from '../../src/components/OnboardingScreen';
import { useAuth } from '../../src/hooks';
import { useTheme } from '../../src/hooks/useTheme';
import { useCircleStore } from '../../src/store/circleStore';
import { isValidEmail, normalizeEmail } from '../../src/lib/circleInvites';

type Phase = 'details' | 'code';
const RESEND_AFTER_S = 30;

/**
 * Screen 2: name + email → "Send code" → 6-digit email code.
 * With ?mode=signin it's the passwordless sign-in for existing accounts
 * (no name field, no progress bar, never creates an account).
 * After a successful verify, the (auth) layout sends the user into the app,
 * where first-run users are routed to Circle onboarding.
 */
export default function SignUpScreen() {
  const { mode } = useLocalSearchParams<{ mode?: string }>();
  const isSignIn = mode === 'signin';
  const { colors } = useTheme();
  const { sendEmailCode, verifyEmailCode, isLoading } = useAuth();
  const pendingInvite = useCircleStore((s) => s.pendingInvite);
  const setPendingInvite = useCircleStore((s) => s.setPendingInvite);

  const [phase, setPhase] = useState<Phase>('details');
  const [name, setName] = useState(pendingInvite?.inviteeName ?? '');
  const [email, setEmail] = useState(pendingInvite?.inviteeEmail ?? '');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{ name?: string; email?: string }>({});
  const [resendIn, setResendIn] = useState(0);

  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);

  async function handleSendCode() {
    const errs: typeof fieldErrors = {};
    if (!isSignIn && !name.trim()) errs.name = 'Enter your name';
    if (!isValidEmail(email)) errs.email = 'Enter a valid email address';
    setFieldErrors(errs);
    if (Object.keys(errs).length) return;

    setError(null);
    const result = await sendEmailCode(normalizeEmail(email), {
      createUser: !isSignIn,
      fullName: isSignIn ? undefined : name,
      invite: isSignIn || !pendingInvite ? null : { kind: pendingInvite.kind, value: pendingInvite.value },
    });
    if (result.error) {
      setError(result.error.message);
      return;
    }
    setCode('');
    setPhase('code');
    setResendIn(RESEND_AFTER_S);
  }

  async function handleVerify() {
    if (!/^\d{6,8}$/.test(code.trim())) {
      setError('Enter the code from the email.');
      return;
    }
    setError(null);
    const result = await verifyEmailCode(normalizeEmail(email), code);
    if (result.error) {
      setError(result.error.message);
      return;
    }
    // The invite has been applied by the database on sign-up.
    setPendingInvite(null);
    // (auth)/_layout redirects to the app once the session lands.
  }

  if (phase === 'code') {
    return (
      <OnboardingScreen
        showBack
        onBack={() => {
          setPhase('details');
          setError(null);
        }}
        footer={
          <>
            <Button label="Verify" onPress={handleVerify} isLoading={isLoading} fullWidth size="lg" />
            <TextLink
              label={resendIn > 0 ? `Resend code in ${resendIn}s` : 'Resend code'}
              onPress={handleSendCode}
              disabled={resendIn > 0 || isLoading}
            />
          </>
        }
      >
        {!isSignIn && <StepProgress step={1} total={3} />}
        <Text accessibilityRole="header" style={{ color: colors.textPrimary, fontSize: 26, fontFamily: 'SpaceGrotesk-Bold', marginBottom: 8 }}>
          Check your email
        </Text>
        <Text style={{ color: colors.textSecondary, fontSize: 15, lineHeight: 22, marginBottom: 24 }}>
          We sent a code to <Text style={{ color: '#4F6EF7', fontFamily: 'Inter-SemiBold' }}>{normalizeEmail(email)}</Text>.
          Enter it below.
        </Text>
        {error && <ErrorBanner message={error} />}
        <Input
          label="Code"
          value={code}
          onChangeText={(v) => setCode(v.replace(/\D+/g, '').slice(0, 8))}
          placeholder="123456"
          keyboardType="number-pad"
          textContentType="oneTimeCode"
          autoComplete="one-time-code"
          autoFocus
          maxLength={8}
          onSubmitEditing={handleVerify}
        />
      </OnboardingScreen>
    );
  }

  return (
    <OnboardingScreen
      showBack
      footer={
        <Button label="Send code" onPress={handleSendCode} isLoading={isLoading} fullWidth size="lg" />
      }
    >
      {!isSignIn && <StepProgress step={1} total={3} />}
      <Text accessibilityRole="header" style={{ color: colors.textPrimary, fontSize: 26, fontFamily: 'SpaceGrotesk-Bold', marginBottom: 8 }}>
        {isSignIn ? 'Sign in with a code' : 'Create your account'}
      </Text>
      <Text style={{ color: colors.textSecondary, fontSize: 15, lineHeight: 22, marginBottom: 24 }}>
        {isSignIn
          ? 'Enter your email and we\'ll send you a sign-in code.'
          : 'No password needed. We\'ll email you a code to confirm it\'s you.'}
      </Text>

      {pendingInvite?.inviterName && !isSignIn && (
        <View
          style={{
            backgroundColor: 'rgba(79,110,247,0.08)',
            borderWidth: 1,
            borderColor: 'rgba(79,110,247,0.25)',
            borderRadius: 16,
            padding: 14,
            marginBottom: 20,
          }}
        >
          <Text style={{ color: colors.textPrimary, fontSize: 14 }}>
            You're joining <Text style={{ fontFamily: 'Inter-SemiBold' }}>{pendingInvite.inviterName}</Text>'s Circle of Trust.
          </Text>
        </View>
      )}

      {error && <ErrorBanner message={error} />}

      <View style={{ gap: 16 }}>
        {!isSignIn && (
          <Input
            label="Your name"
            value={name}
            onChangeText={setName}
            placeholder="Jordan Taylor"
            autoCapitalize="words"
            autoComplete="name"
            textContentType="name"
            error={fieldErrors.name}
          />
        )}
        <Input
          label="Email"
          value={email}
          onChangeText={setEmail}
          placeholder="you@example.com"
          keyboardType="email-address"
          autoCapitalize="none"
          autoComplete="email"
          textContentType="emailAddress"
          error={fieldErrors.email}
          onSubmitEditing={handleSendCode}
        />
      </View>

      {!isSignIn && (
        <Text style={{ color: colors.textMuted, fontSize: 12, textAlign: 'center', marginTop: 24 }}>
          By joining, you agree to our Terms of Service and Privacy Policy.
        </Text>
      )}
    </OnboardingScreen>
  );
}
