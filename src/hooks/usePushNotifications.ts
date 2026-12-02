import { useEffect } from 'react';
import * as Notifications from 'expo-notifications';
import { router, type Href } from 'expo-router';
import { useSession } from './useSession';
import { registerPushToken } from '../lib/pushTokens';
import { routeForNotification } from '../lib/notificationPrefs';
import { refreshCircleRequests } from './useCircleRequests';

// Show notifications as banners while the app is in the foreground.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

function openFromNotification(response: Notifications.NotificationResponse | null) {
  if (!response) return;
  const data = response.notification.request.content.data as Record<string, unknown> | undefined;
  const route = routeForNotification(data);
  if (route) router.push(route as Href);
}

/**
 * Registers this device for push once signed in, keeps in-app state fresh
 * when a notification arrives, and opens the right screen when one is tapped
 * (including when the tap launched the app).
 */
export function usePushNotifications() {
  const { userId } = useSession();

  useEffect(() => {
    if (!userId) return;

    void registerPushToken();

    // Cold start: the app was opened by tapping a notification.
    let handledLaunch = false;
    void Notifications.getLastNotificationResponseAsync().then((response) => {
      if (handledLaunch || !response) return;
      handledLaunch = true;
      openFromNotification(response);
      void Notifications.clearLastNotificationResponseAsync();
    });

    const received = Notifications.addNotificationReceivedListener((notification) => {
      const type = (notification.request.content.data as Record<string, unknown> | undefined)?.type;
      if (type === 'circle_request') void refreshCircleRequests();
    });

    const tapped = Notifications.addNotificationResponseReceivedListener((response) => {
      handledLaunch = true;
      openFromNotification(response);
    });

    return () => {
      received.remove();
      tapped.remove();
    };
  }, [userId]);
}
