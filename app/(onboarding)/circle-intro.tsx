import { useState } from 'react';
import { View, Text, Alert, Linking } from 'react-native';
import { router } from 'expo-router';
import * as Contacts from 'expo-contacts/legacy';
import { Button } from '../../src/components/Button';
import { StepProgress } from '../../src/components/StepProgress';
import { OnboardingScreen, TextLink } from '../../src/components/OnboardingScreen';
import { useTheme } from '../../src/hooks/useTheme';
import { useFinishOnboarding } from '../../src/hooks/useFinishOnboarding';
import { useCircleStore } from '../../src/store/circleStore';

// Screen 3: explains the Circle of Trust. Contacts permission is requested
// only when the user taps "Choose from my contacts" — never on arrival.
export default function CircleIntroScreen() {
  const { colors } = useTheme();
  const { isFirstRun, finish } = useFinishOnboarding();
  const setSelection = useCircleStore((s) => s.setSelection);
  const [isAsking, setIsAsking] = useState(false);

  async function chooseFromContacts() {
    setIsAsking(true);
    const { status, canAskAgain } = await Contacts.requestPermissionsAsync();
    setIsAsking(false);
    if (status === 'granted') {
      setSelection([]);
      router.push({ pathname: '/(onboarding)/pick-people', params: { source: 'contacts' } });
      return;
    }
    Alert.alert(
      'No access to contacts',
      'You can still add people by email or phone number. To pick from your contacts, allow access in Settings.',
      [
        { text: 'Not now', style: 'cancel' },
        { text: 'Add manually', onPress: addByEmail },
        ...(canAskAgain ? [] : [{ text: 'Open Settings', onPress: () => void Linking.openSettings() }]),
      ],
    );
  }

  function addByEmail() {
    setSelection([]);
    router.push({ pathname: '/(onboarding)/pick-people', params: { source: 'manual' } });
  }

  return (
    <OnboardingScreen
      showBack={!isFirstRun}
      footer={
        <>
          <Button label="Choose from my contacts" onPress={chooseFromContacts} isLoading={isAsking} fullWidth size="lg" />
          <Button label="Add by email or phone" variant="secondary" onPress={addByEmail} fullWidth size="lg" />
          {isFirstRun && <TextLink label="I'll do this later" onPress={() => void finish({ circleStarted: false })} />}
        </>
      }
    >
      {isFirstRun && <StepProgress step={2} total={3} />}

      <View
        style={{
          width: 88,
          height: 88,
          borderRadius: 44,
          backgroundColor: 'rgba(79,110,247,0.12)',
          alignItems: 'center',
          justifyContent: 'center',
          marginBottom: 20,
        }}
      >
        <Text style={{ fontSize: 40 }} accessibilityElementsHidden importantForAccessibility="no">🤝</Text>
      </View>

      <Text accessibilityRole="header" style={{ color: colors.textPrimary, fontSize: 26, fontFamily: 'SpaceGrotesk-Bold', marginBottom: 8 }}>
        Meet your Circle of Trust
      </Text>
      <Text style={{ color: colors.textSecondary, fontSize: 15, lineHeight: 22, marginBottom: 24 }}>
        Your circle is the small group of people you'd personally vouch for. When you need help, MyKonnect looks
        through them first.
      </Text>

      <View
        style={{
          backgroundColor: colors.bgCard,
          borderWidth: 1,
          borderColor: colors.border,
          borderRadius: 16,
          padding: 16,
          gap: 16,
        }}
      >
        <Point emoji="👥" title="Start with 3–5 people" body="Friends, colleagues, anyone you'd trust with a recommendation." />
        <Point emoji="✏️" title="Change it anytime" body="Add or remove anyone whenever you like." />
        <Point emoji="💬" title="They don't need the app yet" body="Text them from your phone or let us email them. Nothing goes out until you tap Send." />
      </View>

      <Text style={{ color: colors.textMuted, fontSize: 12, lineHeight: 18, marginTop: 16 }}>
        If you choose from your contacts, we save scrambled (hashed) versions of their emails and phone numbers to find
        people you both know. We only store a real email or number for the people you pick to invite.
      </Text>
    </OnboardingScreen>
  );
}

function Point({ emoji, title, body }: { emoji: string; title: string; body: string }) {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: 'row' }}>
      <Text style={{ fontSize: 20, marginRight: 12 }} accessibilityElementsHidden importantForAccessibility="no">
        {emoji}
      </Text>
      <View style={{ flex: 1 }}>
        <Text style={{ color: colors.textPrimary, fontSize: 15, fontFamily: 'Inter-SemiBold', marginBottom: 2 }}>{title}</Text>
        <Text style={{ color: colors.textSecondary, fontSize: 13, lineHeight: 19 }}>{body}</Text>
      </View>
    </View>
  );
}
