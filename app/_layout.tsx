import '../global.css';
import { useEffect } from 'react';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { Text, TextInput } from 'react-native';
import { vars } from 'nativewind';
import {
  useFonts,
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
} from '@expo-google-fonts/inter';
import { SpaceGrotesk_700Bold } from '@expo-google-fonts/space-grotesk';
import { useAuth } from '../src/hooks';
import { useTheme } from '../src/hooks/useTheme';
import { tailwindColorVars } from '../src/theme';

const THEME_VARS = {
  dark: vars(tailwindColorVars.dark),
  light: vars(tailwindColorVars.light),
};

SplashScreen.preventAutoHideAsync();

// Apply Inter as the default font for all Text and TextInput components
(Text as any).defaultProps = { ...((Text as any).defaultProps || {}), style: { fontFamily: 'Inter' } };
(TextInput as any).defaultProps = { ...((TextInput as any).defaultProps || {}), style: { fontFamily: 'Inter' } };

export default function RootLayout() {
  const { isInitialized } = useAuth();
  const { colors, isDark } = useTheme();
  const [fontsLoaded, fontError] = useFonts({
    Inter: Inter_400Regular,
    'Inter-Medium': Inter_500Medium,
    'Inter-SemiBold': Inter_600SemiBold,
    'Inter-Bold': Inter_700Bold,
    'SpaceGrotesk-Bold': SpaceGrotesk_700Bold,
  });

  const fontsReady = fontsLoaded || !!fontError;

  useEffect(() => {
    if (isInitialized && fontsReady) {
      SplashScreen.hideAsync();
    }
  }, [isInitialized, fontsReady]);

  // Don't render any screen until the custom fonts are registered. Text laid
  // out with the fallback font isn't re-measured when Inter / Space Grotesk
  // arrive, which clipped headings like "Your Circle of Trust".
  if (!fontsReady) return null;

  return (
    // THEME_VARS makes the surface-* / text-* Tailwind classes follow the theme.
    <GestureHandlerRootView style={[{ flex: 1 }, isDark ? THEME_VARS.dark : THEME_VARS.light]}>
      <StatusBar style={colors.statusBar} />
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="(auth)" />
        <Stack.Screen name="(app)" />
        <Stack.Screen name="(onboarding)" />
        <Stack.Screen name="accept-invite" />
        <Stack.Screen name="invite/[token]" />
        <Stack.Screen name="+not-found" />
      </Stack>
    </GestureHandlerRootView>
  );
}
