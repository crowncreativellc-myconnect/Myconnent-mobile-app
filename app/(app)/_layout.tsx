import { useEffect, useState } from 'react';
import { AppState, View } from 'react-native';
import { Tabs, router } from 'expo-router';
import { useSession } from '../../src/hooks';
import { usePushNotifications } from '../../src/hooks/usePushNotifications';
import { TabIcon, ChatsIcon } from '../../src/components/TabIcons';
import { ShoutIcon } from '../../src/components/ShoutIcon';
import { useTheme } from '../../src/hooks/useTheme';
import { brand } from '../../src/theme';
import { supabase, realtimeChannel, closeRealtimeChannel } from '../../src/lib/supabase';
import { identifyPurchaser } from '../../src/lib/purchases';
import { refreshCircleRequests, useCircleRequestStore } from '../../src/hooks/useCircleRequests';

/** Tab options for screens that live in the tab navigator but have no tab button. */
const HIDDEN_TAB = {
  tabBarButton: () => null,
  tabBarItemStyle: { display: 'none' },
} as const;

function UnreadDot() {
  return (
    <View
      style={{
        position: 'absolute',
        top: -2,
        right: -4,
        width: 8,
        height: 8,
        borderRadius: 4,
        backgroundColor: '#EF4444',
      }}
    />
  );
}

export default function AppLayout() {
  const { isAuthenticated, isInitialized, profile } = useSession();
  const { colors } = useTheme();
  const [hasUnread, setHasUnread] = useState(false);
  const circleRequestCount = useCircleRequestStore((s) => s.requests.length);
  usePushNotifications();

  useEffect(() => {
    if (isInitialized && !isAuthenticated) {
      router.replace('/(auth)/welcome');
    }
  }, [isAuthenticated, isInitialized]);

  // Tie in-app purchases to this account (no-op while subscriptions are off).
  useEffect(() => {
    if (profile?.id) void identifyPurchaser(profile.id);
  }, [profile?.id]);

  // Circle requests (someone on MyKonnect added you to their circle): load on
  // sign-in and whenever the app comes back to the foreground.
  useEffect(() => {
    if (!profile?.id) {
      useCircleRequestStore.getState().reset();
      return;
    }
    void refreshCircleRequests();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refreshCircleRequests();
    });
    return () => sub.remove();
  }, [profile?.id]);

  // First-run gate: profile.contacts_onboarded is false until the user has
  // finished (or skipped) Circle of Trust onboarding.
  useEffect(() => {
    if (!isInitialized || !isAuthenticated || !profile) return;
    if (!(profile.contacts_onboarded ?? false)) {
      router.replace('/(onboarding)/circle-intro');
    }
  }, [isInitialized, isAuthenticated, profile]);

  // Live unread message count via Realtime
  useEffect(() => {
    if (!profile?.id) return;

    const checkUnread = async () => {
      const { count } = await supabase
        .from('chat_messages')
        .select('*', { count: 'exact', head: true })
        .eq('is_read', false)
        .neq('sender_id', profile.id);
      setHasUnread((count ?? 0) > 0);
    };

    checkUnread();

    const channel = realtimeChannel('unread-badge')
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'chat_messages' },
        () => checkUnread(),
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'chat_messages' },
        () => checkUnread(),
      )
      .subscribe();

    return () => closeRealtimeChannel(channel);
  }, [profile?.id]);

  return (
    <Tabs
      // Hidden screens (Settings, Edit Profile, a person's profile, chat,
      // shout details) live inside the tab navigator. The default back
      // behaviour jumps to the first tab (Home); "history" returns to the
      // screen you came from instead.
      backBehavior="history"
      screenOptions={{
        headerShown: false,
        tabBarStyle: {
          backgroundColor: colors.tabBar,
          borderTopColor: colors.tabBarBorder,
          borderTopWidth: 1,
          height: 82,
          paddingBottom: 16,
          paddingTop: 10,
        },
        tabBarActiveTintColor: colors.isDark ? brand.teal : brand.navy,
        tabBarInactiveTintColor: colors.isDark ? colors.textSecondary : colors.textMuted,
        tabBarLabelStyle: {
          fontSize: 9,
          fontFamily: 'Inter-SemiBold',
          marginTop: 3,
          letterSpacing: 0.2,
        },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Home',
          tabBarIcon: ({ focused }) => <TabIcon tab="home" size={26} active={focused} />,
        }}
      />
      <Tabs.Screen
        name="shout"
        options={{
          title: 'Konnect',
          tabBarIcon: ({ focused }) => <ShoutIcon size={26} active={focused} />,
        }}
      />
      <Tabs.Screen
        name="connections"
        options={{
          title: 'Circle',
          tabBarIcon: ({ focused }) => (
            <View>
              <TabIcon tab="circle" size={26} active={focused} />
              {circleRequestCount > 0 && <UnreadDot />}
            </View>
          ),
          tabBarAccessibilityLabel:
            circleRequestCount > 0
              ? `Circle, ${circleRequestCount} new ${circleRequestCount === 1 ? 'request' : 'requests'}`
              : 'Circle',
        }}
      />
      <Tabs.Screen
        name="chats"
        options={{
          title: 'Messages',
          tabBarIcon: ({ focused }) => (
            <View>
              <ChatsIcon size={26} active={focused} />
              {hasUnread && <UnreadDot />}
            </View>
          ),
        }}
      />
      <Tabs.Screen
        name="points"
        options={{
          title: 'Points',
          tabBarIcon: ({ focused }) => <TabIcon tab="points" size={26} active={focused} />,
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: 'Profile',
          tabBarIcon: ({ focused }) => <TabIcon tab="profile" size={26} active={focused} />,
        }}
      />
      {/* Screens without a tab button. Don't use `href: null` here: since
          expo-router 58 it marks the screen `hidden`, and focusing a hidden
          tab redirects to Home — so Settings, Edit Profile, chats etc. bounced
          straight back to the Home tab. Hide only the button instead. */}
      <Tabs.Screen name="chat" options={HIDDEN_TAB} />
      <Tabs.Screen name="settings" options={HIDDEN_TAB} />
      <Tabs.Screen name="change-password" options={HIDDEN_TAB} />
      <Tabs.Screen name="upgrade" options={HIDDEN_TAB} />
      <Tabs.Screen name="shout/[id]" options={HIDDEN_TAB} />
      <Tabs.Screen name="shout-detail" options={HIDDEN_TAB} />
      <Tabs.Screen name="profile-edit" options={HIDDEN_TAB} />
      <Tabs.Screen name="connection-detail" options={HIDDEN_TAB} />
    </Tabs>
  );
}
