import { useEffect, useState } from 'react';
import { View, Text, Alert } from 'react-native';
import { router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button } from '../../src/components/Button';
import { Input } from '../../src/components/Input';
import { useAuth } from '../../src/hooks';
import { TextLink } from '../../src/components/TextLink';

type Phase = 'email' | 'code';
const RESEND_AFTER_S = 30;
const MIN_PASSWORD_LENGTH = 8;

/**
 * Code-based password reset: email → 8-digit code + new password.
 * Also how passwordless (code sign-up) accounts set a password for the first
 * time. On success the session lands and the (auth) layout redirects into
 * the app.
 */
export default function ForgotPasswordScreen() {
  const { sendPasswordResetCode, resetPasswordWithCode, isLoading } = useAuth();
  const [phase, setPhase] = useState<Phase>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSending, setIsSending] = useState(false);
  const [resendIn, setResendIn] = useState(0);

  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);

  const handleSendCode = async () => {
    setError(null);
    if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError('Enter a valid email address');
      return;
    }
    setIsSending(true);
    const result = await sendPasswordResetCode(email);
    setIsSending(false);
    if (result.error) {
      setError(result.error.message);
      return;
    }
    setCode('');
    setPhase('code');
    setResendIn(RESEND_AFTER_S);
  };

  const handleReset = async () => {
    setError(null);
    if (!/^\d{6,8}$/.test(code.trim())) {
      setError('Enter the code from the email.');
      return;
    }
    if (password.length < MIN_PASSWORD_LENGTH) {
      setError(`Use at least ${MIN_PASSWORD_LENGTH} characters for your password.`);
      return;
    }
    if (password !== confirm) {
      setError('The passwords don\'t match.');
      return;
    }
    const result = await resetPasswordWithCode(email, code, password);
    if (result.error) {
      // The screen may already be gone if the code verified (session landed),
      // so surface errors with a native alert as well.
      setError(result.error.message);
      Alert.alert('Password not changed', result.error.message);
      return;
    }
    Alert.alert('Password updated', 'You\'re signed in. Use your new password next time.');
  };

  return (
    <SafeAreaView className="flex-1 bg-surface">
      <View className="flex-1 px-6 pt-8">
        <View className="mb-10">
          <TextLink
            label="← Back"
            accessibilityLabel="Back"
            align="left"
            onPress={() => {
              if (phase === 'code') {
                setPhase('email');
                setError(null);
              } else {
                router.back();
              }
            }}
          />
        </View>

        <Text className="text-text-primary text-2xl font-heading mb-2">
          {phase === 'email' ? 'Reset your password' : 'Enter code & new password'}
        </Text>
        <Text className="text-text-secondary text-base mb-8 leading-relaxed">
          {phase === 'email' ? (
            'Enter the email tied to your MyKonnect account and we\'ll send you a code. This also works if you signed up with a code and never set a password.'
          ) : (
            <>
              We sent a code to <Text className="text-text-primary font-semibold">{email.trim().toLowerCase()}</Text>.
            </>
          )}
        </Text>

        {error && (
          <View className="bg-brand-danger/10 border border-brand-danger/30 rounded-2xl px-4 py-3 mb-4">
            <Text className="text-brand-danger text-sm">{error}</Text>
          </View>
        )}

        {phase === 'email' ? (
          <>
            <Input
              label="Email address"
              value={email}
              onChangeText={setEmail}
              placeholder="you@example.com"
              keyboardType="email-address"
              autoCapitalize="none"
              autoComplete="email"
              onSubmitEditing={handleSendCode}
            />
            <Button label="Send Code" onPress={handleSendCode} isLoading={isSending} fullWidth size="lg" className="mt-6" />
          </>
        ) : (
          <>
            <Input
              label="Code"
              value={code}
              onChangeText={(v) => setCode(v.replace(/\D+/g, '').slice(0, 8))}
              placeholder="12345678"
              keyboardType="number-pad"
              textContentType="oneTimeCode"
              autoComplete="one-time-code"
              autoFocus
              maxLength={8}
            />
            <View className="mt-4">
              <Input
                label="New password"
                value={password}
                onChangeText={setPassword}
                placeholder={`At least ${MIN_PASSWORD_LENGTH} characters`}
                secureTextEntry
                autoCapitalize="none"
                textContentType="newPassword"
                autoComplete="new-password"
              />
            </View>
            <View className="mt-4">
              <Input
                label="Confirm new password"
                value={confirm}
                onChangeText={setConfirm}
                secureTextEntry
                autoCapitalize="none"
                textContentType="newPassword"
                autoComplete="new-password"
                onSubmitEditing={handleReset}
              />
            </View>
            <Button label="Set Password" onPress={handleReset} isLoading={isLoading} fullWidth size="lg" className="mt-6" />
            <View className="mt-4">
              <TextLink
                label={resendIn > 0 ? `Resend code in ${resendIn}s` : 'Resend code'}
                onPress={handleSendCode}
                disabled={resendIn > 0 || isSending}
              />
            </View>
          </>
        )}
      </View>
    </SafeAreaView>
  );
}
