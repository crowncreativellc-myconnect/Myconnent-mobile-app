import { View, Text } from 'react-native';
import { router } from 'expo-router';
import { Button } from '../../src/components/Button';
import { Logo } from '../../src/components/Logo';
import { OnboardingScreen, TextLink } from '../../src/components/OnboardingScreen';
import { fonts } from '../../src/theme';
import { useTheme } from '../../src/hooks/useTheme';

// Screen 1 of the first-run flow.
export default function WelcomeScreen() {
  const { colors } = useTheme();

  return (
    <OnboardingScreen
      footer={
        <>
          <Button label="Get started" onPress={() => router.push('/(auth)/sign-up')} fullWidth size="lg" />
          <TextLink label="I was invited by someone" onPress={() => router.push('/accept-invite')} />
          <View style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center' }}>
            <Text style={{ color: colors.textSecondary, fontSize: 16 }}>Already have an account? </Text>
            <TextLink label="Sign in" onPress={() => router.push('/(auth)/login')} />
          </View>
        </>
      }
    >
      {/* Decorative circle, as on the other auth screens */}
      <View
        pointerEvents="none"
        style={{
          position: 'absolute',
          top: -40,
          right: -80,
          width: 280,
          height: 280,
          borderRadius: 140,
          backgroundColor: 'rgba(79,110,247,0.06)',
        }}
      />
      <View style={{ flex: 1, justifyContent: 'center' }}>
        <View style={{ alignItems: 'center', marginBottom: 40 }}>
          <Logo variant="compact" size="lg" />
        </View>
        <Text
          accessibilityRole="header"
          style={{ color: colors.textPrimary, fontSize: 36, lineHeight: 42, fontFamily: fonts.heading, letterSpacing: -0.5, marginBottom: 12 }}
        >
          Your people, all in one circle.
        </Text>
        <Text style={{ color: colors.textSecondary, fontSize: 16, lineHeight: 24 }}>
          MyKonnect is built on the people you already trust. Start your Circle of Trust and get help through
          friends, not strangers.
        </Text>
      </View>
    </OnboardingScreen>
  );
}
