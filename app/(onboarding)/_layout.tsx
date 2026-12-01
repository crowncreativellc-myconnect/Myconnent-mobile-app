import { useEffect } from 'react';
import { Stack, router } from 'expo-router';
import { useSession } from '../../src/hooks';
import { useTheme } from '../../src/hooks/useTheme';

// Circle of Trust onboarding (screens 3–5). Shown on first run, and reused
// from Home's "+ Add someone" / "Finish your circle" later on.
export default function OnboardingLayout() {
  const { isAuthenticated, isInitialized } = useSession();
  const { colors } = useTheme();

  useEffect(() => {
    if (isInitialized && !isAuthenticated) {
      router.replace('/(auth)/welcome');
    }
  }, [isAuthenticated, isInitialized]);

  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.bg },
        animation: 'slide_from_right',
      }}
    >
      <Stack.Screen name="circle-intro" />
      <Stack.Screen name="pick-people" />
      <Stack.Screen name="send-invites" />
    </Stack>
  );
}
