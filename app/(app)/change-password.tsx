import { useEffect, useState } from 'react';
import { View, Text, Alert, ScrollView } from 'react-native';
import { router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button } from '../../src/components/Button';
import { Input } from '../../src/components/Input';
import { TextLink } from '../../src/components/TextLink';
import { useAuth } from '../../src/hooks/useAuth';
import { useSession } from '../../src/hooks/useSession';
import { useTheme } from '../../src/hooks/useTheme';

type Phase = 'intro' | 'code';
const RESEND_AFTER_S = 30;
const MIN_PASSWORD_LENGTH = 8;

/**
 * Change (or first-time set) password while signed in. Requires a code
 * emailed to the account's address, so someone holding an unlocked phone
 * can't silently take over the account. The code is checked server-side
 * (recovery OTP) before the new password is saved.
 */
export default function ChangePasswordScreen() {
  const { colors } = useTheme();
  const { profile } = useSession();
  const { sendPasswordResetCode, resetPasswordWithCode, isLoading } = useAuth();
  const email = profile?.email ?? '';

  const [phase, setPhase] = useState<Phase>('intro');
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
    if (!email) {
      setError('Your account has no email address on file.');
      return;
    }
    setError(null);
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

  const handleSave = async () => {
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
      setError(result.error.message);
      return;
    }
    Alert.alert('Password updated', 'Use your new password next time you sign in.', [
      { text: 'OK', onPress: () => router.back() },
    ]);
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={['top']}>
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 16, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
        <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 24 }}>
          <View style={{ marginRight: 16 }}>
            <TextLink label="← Back" accessibilityLabel="Back" align="left" onPress={() => router.back()} />
          </View>
          <Text style={{ color: colors.textPrimary, fontSize: 24, fontFamily: 'SpaceGrotesk-Bold' }}>Password</Text>
        </View>

        <Text style={{ color: colors.textSecondary, fontSize: 15, lineHeight: 22, marginBottom: 24 }}>
          {phase === 'intro' ? (
            <>
              To keep your account safe, we'll email a code to{' '}
              <Text style={{ color: colors.textPrimary, fontFamily: 'Inter-SemiBold' }}>{email}</Text> before you
              set a new password.
            </>
          ) : (
            <>
              We sent a code to <Text style={{ color: colors.textPrimary, fontFamily: 'Inter-SemiBold' }}>{email}</Text>.
              Enter it with your new password.
            </>
          )}
        </Text>

        {error && (
          <View style={{ backgroundColor: 'rgba(239,68,68,0.1)', borderColor: 'rgba(239,68,68,0.3)', borderWidth: 1, borderRadius: 16, paddingHorizontal: 16, paddingVertical: 12, marginBottom: 16 }}>
            <Text style={{ color: '#EF4444', fontSize: 14 }}>{error}</Text>
          </View>
        )}

        {phase === 'intro' ? (
          <Button label="Email Me a Code" onPress={handleSendCode} isLoading={isSending} fullWidth size="lg" />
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
            <View style={{ marginTop: 16 }}>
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
            <View style={{ marginTop: 16 }}>
              <Input
                label="Confirm new password"
                value={confirm}
                onChangeText={setConfirm}
                secureTextEntry
                autoCapitalize="none"
                textContentType="newPassword"
                autoComplete="new-password"
                onSubmitEditing={handleSave}
              />
            </View>
            <View style={{ marginTop: 24 }}>
              <Button label="Save Password" onPress={handleSave} isLoading={isLoading} fullWidth size="lg" />
            </View>
            <View style={{ marginTop: 16 }}>
              <TextLink
                label={resendIn > 0 ? `Resend code in ${resendIn}s` : 'Resend code'}
                onPress={handleSendCode}
                disabled={resendIn > 0 || isSending}
              />
            </View>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
