import type { ReactNode } from 'react';
import { View, Text, ScrollView, KeyboardAvoidingView, Platform } from 'react-native';
import { router } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from '../hooks/useTheme';
import { TextLink } from './TextLink';

export { TextLink };

interface OnboardingScreenProps {
  children: ReactNode;
  /** Pinned below the scroll area (primary actions). */
  footer?: ReactNode;
  showBack?: boolean;
  onBack?: () => void;
  scroll?: boolean;
}

/**
 * Shared shell for the welcome / sign-up / circle onboarding screens: the
 * app's gradient background, safe area, keyboard handling and "← Back" link,
 * matching the existing auth screens.
 */
export function OnboardingScreen({ children, footer, showBack = false, onBack, scroll = true }: OnboardingScreenProps) {
  const { colors } = useTheme();
  const body = (
    <View style={{ flex: 1, paddingHorizontal: 24, paddingTop: 16, paddingBottom: 16 }}>
      {showBack && (
        <View style={{ marginBottom: 12 }}>
          <TextLink label="← Back" accessibilityLabel="Back" align="left" onPress={onBack ?? (() => router.back())} />
        </View>
      )}
      {children}
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <LinearGradient
        colors={colors.gradientBg}
        start={{ x: 0, y: 0 }}
        end={{ x: 0, y: 1 }}
        style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
      />
      <SafeAreaView style={{ flex: 1 }}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
          {scroll ? (
            <ScrollView
              contentContainerStyle={{ flexGrow: 1 }}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              {body}
            </ScrollView>
          ) : (
            body
          )}
          {footer && <View style={{ paddingHorizontal: 24, paddingBottom: 16, gap: 8 }}>{footer}</View>}
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}

export function ErrorBanner({ message }: { message: string }) {
  return (
    <View
      accessibilityRole="alert"
      style={{
        backgroundColor: 'rgba(239,68,68,0.1)',
        borderWidth: 1,
        borderColor: 'rgba(239,68,68,0.3)',
        borderRadius: 16,
        paddingHorizontal: 16,
        paddingVertical: 12,
        marginBottom: 16,
      }}
    >
      <Text style={{ color: '#EF4444', fontSize: 14 }}>{message}</Text>
    </View>
  );
}
