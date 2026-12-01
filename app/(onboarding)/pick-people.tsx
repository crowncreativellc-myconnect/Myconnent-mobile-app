import { useEffect, useMemo, useState } from 'react';
import { View, Text, FlatList, TouchableOpacity, Alert, Linking } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import * as Contacts from 'expo-contacts/legacy';
import { Button } from '../../src/components/Button';
import { Input } from '../../src/components/Input';
import { Avatar } from '../../src/components/Avatar';
import { LoadingSpinner } from '../../src/components/LoadingSpinner';
import { StepProgress } from '../../src/components/StepProgress';
import { OnboardingScreen, ErrorBanner } from '../../src/components/OnboardingScreen';
import { useTheme } from '../../src/hooks/useTheme';
import { useSession } from '../../src/hooks/useSession';
import { useCircle } from '../../src/hooks/useCircle';
import { useFinishOnboarding } from '../../src/hooks/useFinishOnboarding';
import { useCircleStore } from '../../src/store/circleStore';
import { uploadContactHashes } from '../../src/lib/contactUpload';
import { CIRCLE_GOAL, isValidEmail, normalizeEmail, type CirclePerson } from '../../src/lib/circleInvites';

interface ContactRow {
  key: string;
  name: string;
  email: string;
}

// Screen 4: searchable contact list with checkboxes + manual add by email.
// Selected people show as chips at the top. Nothing is sent from here.
export default function PickPeopleScreen() {
  const { source } = useLocalSearchParams<{ source?: string }>();
  // State, not just the route param: "Add by email" users can switch to their contacts here.
  const [fromContacts, setFromContacts] = useState(source === 'contacts');
  const [isAskingContacts, setIsAskingContacts] = useState(false);
  const { colors } = useTheme();
  const { userId } = useSession();
  const { invites, addPeople } = useCircle();
  const { isFirstRun, finish } = useFinishOnboarding();
  const selection = useCircleStore((s) => s.selection);
  const setSelection = useCircleStore((s) => s.setSelection);
  const setIdsToSend = useCircleStore((s) => s.setIdsToSend);

  const [contacts, setContacts] = useState<ContactRow[]>([]);
  const [withoutEmail, setWithoutEmail] = useState(0);
  const [isLoadingContacts, setIsLoadingContacts] = useState(fromContacts);
  const [query, setQuery] = useState('');
  const [showManual, setShowManual] = useState(!fromContacts);
  const [manualName, setManualName] = useState('');
  const [manualEmail, setManualEmail] = useState('');
  const [manualError, setManualError] = useState<string | undefined>();
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [justAdded, setJustAdded] = useState<string | null>(null);

  // Load contacts (permission was granted on the previous screen).
  useEffect(() => {
    if (!fromContacts) return;
    let cancelled = false;
    (async () => {
      try {
        const { data } = await Contacts.getContactsAsync({
          fields: [Contacts.Fields.Name, Contacts.Fields.Emails, Contacts.Fields.PhoneNumbers],
          sort: Contacts.SortTypes.FirstName,
        });
        if (cancelled) return;
        const rows: ContactRow[] = [];
        let noEmail = 0;
        const allEmails: string[] = [];
        const allPhones: string[] = [];
        for (const c of data) {
          for (const e of c.emails ?? []) if (e.email) allEmails.push(e.email);
          for (const p of c.phoneNumbers ?? []) if (p.number) allPhones.push(p.number);
          const email = c.emails?.find((e) => e.email && isValidEmail(e.email))?.email;
          if (!email) {
            noEmail++;
            continue;
          }
          rows.push({ key: c.id ?? `${c.name}-${email}`, name: c.name || email, email: normalizeEmail(email) });
        }
        setContacts(rows);
        setWithoutEmail(noEmail);
        // Keep silent 2nd-degree matching working (hashes only; disclosed on the previous screen).
        if (userId) void uploadContactHashes(userId, { emails: allEmails, phones: allPhones });
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Could not read your contacts.');
      } finally {
        if (!cancelled) setIsLoadingContacts(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [fromContacts, userId]);

  const inCircle = useMemo(() => new Set(invites.map((i) => i.invitee_email)), [invites]);
  const selectedEmails = useMemo(() => new Set(selection.map((p) => p.email)), [selection]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return contacts;
    return contacts.filter((c) => c.name.toLowerCase().includes(q) || c.email.includes(q));
  }, [contacts, query]);

  function toggle(person: CirclePerson) {
    setSelection(
      selectedEmails.has(person.email)
        ? selection.filter((p) => p.email !== person.email)
        : [...selection, person],
    );
  }

  async function chooseFromContacts() {
    setIsAskingContacts(true);
    const { status, canAskAgain } = await Contacts.requestPermissionsAsync();
    setIsAskingContacts(false);
    if (status === 'granted') {
      setIsLoadingContacts(true);
      setFromContacts(true);
      return;
    }
    Alert.alert(
      'No access to contacts',
      'To pick from your contacts, allow MyKonnect to access them in Settings. You can keep adding people by email.',
      [
        { text: 'OK', style: 'cancel' },
        ...(canAskAgain ? [] : [{ text: 'Open Settings', onPress: () => void Linking.openSettings() }]),
      ],
    );
  }

  function addManual() {
    const email = normalizeEmail(manualEmail);
    if (!isValidEmail(email)) {
      setManualError('Enter a valid email address');
      return;
    }
    if (inCircle.has(email)) {
      setManualError('They\'re already in your circle');
      return;
    }
    setManualError(undefined);
    const name = manualName.trim() || email;
    if (!selectedEmails.has(email)) {
      setSelection([...selection, { name, email }]);
    }
    setJustAdded(name);
    setManualName('');
    setManualEmail('');
  }

  async function handleContinue() {
    if (selection.length === 0) return;
    setIsSaving(true);
    setError(null);
    const result = await addPeople(selection);
    setIsSaving(false);
    if (result.error || !result.data) {
      setError(result.error?.message ?? 'Could not save your circle.');
      return;
    }
    const draftIds = result.data.filter((r) => r.status === 'draft').map((r) => r.id);
    if (draftIds.length === 0) {
      Alert.alert('Already invited', 'Everyone you picked has already been invited.');
      void finish({ circleStarted: false });
      return;
    }
    setIdsToSend(draftIds);
    router.push('/(onboarding)/send-invites');
  }

  const count = selection.length;
  const hint =
    count === 0
      ? `We suggest ${CIRCLE_GOAL}–5 people to start.`
      : count < CIRCLE_GOAL
        ? `${count} selected · we suggest ${CIRCLE_GOAL}–5, but 1 is fine to start.`
        : `${count} selected`;

  const header = (
    <View>
      {isFirstRun && <StepProgress step={2} total={3} />}
      <Text accessibilityRole="header" style={{ color: colors.textPrimary, fontSize: 26, fontFamily: 'SpaceGrotesk-Bold', marginBottom: 4 }}>
        Pick your people
      </Text>
      <Text style={{ color: colors.textSecondary, fontSize: 14, marginBottom: 16 }} accessibilityLiveRegion="polite">
        {hint}
      </Text>

      {error && <ErrorBanner message={error} />}

      {/* Selected chips */}
      {count > 0 && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 16 }}>
          {selection.map((p) => (
            <TouchableOpacity
              key={p.email}
              onPress={() => toggle(p)}
              accessibilityRole="button"
              accessibilityLabel={`Remove ${p.name}`}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 6,
                paddingLeft: 12,
                paddingRight: 10,
                paddingVertical: 6,
                borderRadius: 12,
                backgroundColor: 'rgba(79,110,247,0.15)',
                borderWidth: 1,
                borderColor: 'rgba(79,110,247,0.35)',
              }}
            >
              <Text style={{ color: colors.textPrimary, fontSize: 14, fontFamily: 'Inter-Medium' }}>{p.name}</Text>
              <Text style={{ color: colors.textSecondary, fontSize: 14 }}>✕</Text>
            </TouchableOpacity>
          ))}
        </View>
      )}

      {/* Manual add */}
      {showManual ? (
        <View
          style={{
            backgroundColor: colors.bgCard,
            borderWidth: 1,
            borderColor: colors.border,
            borderRadius: 16,
            padding: 16,
            gap: 12,
            marginBottom: 16,
          }}
        >
          <Input label="Name" value={manualName} onChangeText={setManualName} placeholder="Sam Rivera" autoCapitalize="words" />
          <Input
            label="Email"
            value={manualEmail}
            onChangeText={setManualEmail}
            placeholder="sam@example.com"
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            error={manualError}
            onSubmitEditing={addManual}
          />
          <Button label="Add to my circle" variant="secondary" size="md" onPress={addManual} fullWidth />
          {justAdded && (
            <Text
              accessibilityLiveRegion="polite"
              style={{ color: colors.accentText, fontSize: 13, fontFamily: 'Inter-Medium', lineHeight: 19 }}
            >
              ✓ {justAdded} added. Add more, or tap the button below to write and send your invites.
            </Text>
          )}
          {!fromContacts && (
            <>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 4 }}>
                <View style={{ flex: 1, height: 1, backgroundColor: colors.border }} />
                <Text style={{ color: colors.textMuted, fontSize: 12 }}>or</Text>
                <View style={{ flex: 1, height: 1, backgroundColor: colors.border }} />
              </View>
              <Button
                label="Choose from my contacts"
                variant="secondary"
                size="md"
                onPress={() => void chooseFromContacts()}
                isLoading={isAskingContacts}
                fullWidth
              />
            </>
          )}
        </View>
      ) : (
        <View style={{ marginBottom: 12 }}>
          <Button label="+ Add someone by email" variant="secondary" size="md" onPress={() => setShowManual(true)} fullWidth />
        </View>
      )}

      {fromContacts && (
        <>
          <Input
            value={query}
            onChangeText={setQuery}
            placeholder="Search contacts"
            autoCapitalize="none"
            autoCorrect={false}
            clearButtonMode="while-editing"
            accessibilityLabel="Search contacts"
          />
          {withoutEmail > 0 && (
            <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 8 }}>
              {withoutEmail} {withoutEmail === 1 ? 'contact has' : 'contacts have'} no email address, so{' '}
              {withoutEmail === 1 ? 'isn\'t' : 'aren\'t'} listed. Add them by email above.
            </Text>
          )}
          <View style={{ height: 8 }} />
        </>
      )}
    </View>
  );

  return (
    <OnboardingScreen
      showBack
      scroll={false}
      footer={
        <Button
          label={count === 0 ? 'Add at least 1 person' : `Next: send ${count} ${count === 1 ? 'invite' : 'invites'}`}
          onPress={handleContinue}
          isLoading={isSaving}
          disabled={count === 0}
          fullWidth
          size="lg"
        />
      }
    >
      <FlatList
        data={fromContacts ? filtered : []}
        keyExtractor={(c) => c.key}
        ListHeaderComponent={header}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        initialNumToRender={20}
        ListEmptyComponent={
          fromContacts ? (
            isLoadingContacts ? (
              <LoadingSpinner label="Loading contacts…" />
            ) : (
              <Text style={{ color: colors.textMuted, fontSize: 14, textAlign: 'center', marginTop: 24 }}>
                {query ? 'No matches.' : 'No contacts with an email address.'}
              </Text>
            )
          ) : undefined
        }
        renderItem={({ item }) => {
          const already = inCircle.has(item.email);
          const checked = already || selectedEmails.has(item.email);
          return (
            <TouchableOpacity
              onPress={() => !already && toggle({ name: item.name, email: item.email })}
              disabled={already}
              accessibilityRole="checkbox"
              accessibilityState={{ checked, disabled: already }}
              accessibilityLabel={`${item.name}, ${item.email}${already ? ', already in your circle' : ''}`}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                paddingVertical: 10,
                borderBottomWidth: 1,
                borderBottomColor: colors.border,
                opacity: already ? 0.5 : 1,
              }}
            >
              <Avatar name={item.name} size="sm" />
              <View style={{ flex: 1, marginLeft: 12 }}>
                <Text style={{ color: colors.textPrimary, fontSize: 15, fontFamily: 'Inter-Medium' }} numberOfLines={1}>
                  {item.name}
                </Text>
                <Text style={{ color: colors.textMuted, fontSize: 12 }} numberOfLines={1}>
                  {already ? 'Already in your circle' : item.email}
                </Text>
              </View>
              <View
                style={{
                  width: 24,
                  height: 24,
                  borderRadius: 7,
                  borderWidth: 2,
                  borderColor: checked ? '#4F6EF7' : colors.border,
                  backgroundColor: checked ? '#4F6EF7' : 'transparent',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {checked && <Text style={{ color: '#fff', fontSize: 14, fontFamily: 'Inter-Bold' }}>✓</Text>}
              </View>
            </TouchableOpacity>
          );
        }}
      />
    </OnboardingScreen>
  );
}
