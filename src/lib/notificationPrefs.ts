// Push notification preferences (Settings → Notifications).
// Stored on profiles.notification_prefs and enforced on the server by
// notify_user() — keep keys and defaults in sync with
// supabase/migrations/20261208_push_notifications.sql.

export type NotificationPrefKey =
  | 'messages'
  | 'shoutMatched'
  | 'shoutAccepted'
  | 'connectionRequest'
  | 'reviewReceived'
  | 'pointsEarned';

export type NotificationPrefs = Record<NotificationPrefKey, boolean>;

export const NOTIFICATION_PREF_DEFAULTS: NotificationPrefs = {
  messages: true,
  shoutMatched: true,
  shoutAccepted: true,
  connectionRequest: true,
  reviewReceived: true,
  pointsEarned: false,
};

export const NOTIFICATION_PREF_ROWS: readonly { key: NotificationPrefKey; label: string }[] = [
  { key: 'messages', label: 'New messages' },
  { key: 'shoutMatched', label: 'Shout-out matched to me' },
  { key: 'shoutAccepted', label: 'My shout-out accepted' },
  { key: 'connectionRequest', label: 'Circle requests & joins' },
  { key: 'reviewReceived', label: 'Review received' },
  { key: 'pointsEarned', label: 'Points earned' },
];

/** Stored prefs (possibly partial or malformed) merged over the defaults. */
export function resolveNotificationPrefs(stored: unknown): NotificationPrefs {
  const out = { ...NOTIFICATION_PREF_DEFAULTS };
  if (stored && typeof stored === 'object' && !Array.isArray(stored)) {
    for (const key of Object.keys(out) as NotificationPrefKey[]) {
      const v = (stored as Record<string, unknown>)[key];
      if (typeof v === 'boolean') out[key] = v;
    }
  }
  return out;
}

/** In-app route for a tapped notification, or null to just open the app. */
export function routeForNotification(
  data: Record<string, unknown> | null | undefined,
): { pathname: string; params?: Record<string, string> } | null {
  const type = data?.type;
  const shoutId = typeof data?.shout_id === 'string' ? data.shout_id : null;
  switch (type) {
    case 'chat_message':
      return shoutId ? { pathname: '/(app)/chat', params: { shoutId } } : { pathname: '/(app)/chats' };
    case 'shout_match':
    case 'shout_accepted':
      return shoutId ? { pathname: '/(app)/shout/[id]', params: { id: shoutId } } : null;
    case 'circle_request':
    case 'circle_joined':
    case 'connection_request':
    case 'connection_accepted':
      return { pathname: '/(app)/connections' };
    case 'review_received':
    case 'trust_tier_upgrade':
      return { pathname: '/(app)/profile' };
    case 'points_earned':
      return { pathname: '/(app)/points' };
    default:
      return null;
  }
}
