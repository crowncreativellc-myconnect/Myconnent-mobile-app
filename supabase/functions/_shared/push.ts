// Pure helpers for Expo push delivery (shared by push-dispatch and tests).
// No imports, no Deno or React Native APIs.

export interface ExpoMessage {
  to: string;
  title: string;
  body: string;
  data: Record<string, unknown>;
  sound: 'default';
  priority: 'high';
  /** Groups a conversation's messages together on iOS. */
  threadId?: string;
  /** Android channel created by the app. */
  channelId: 'default';
}

export interface ExpoTicket {
  status: 'ok' | 'error';
  id?: string;
  message?: string;
  details?: { error?: string };
}

export interface PushContent {
  id: string;
  title: string;
  body: string;
  data: Record<string, unknown>;
}

/** One message per device token, carrying the notification id for the app. */
export function buildExpoMessages(tokens: string[], n: PushContent): ExpoMessage[] {
  const thread =
    typeof n.data.chat_id === 'string' ? `chat-${n.data.chat_id}`
    : typeof n.data.shout_id === 'string' ? `shout-${n.data.shout_id}`
    : typeof n.data.type === 'string' ? n.data.type
    : undefined;
  return [...new Set(tokens)].map((to) => ({
    to,
    title: n.title,
    body: n.body,
    data: { ...n.data, notification_id: n.id },
    sound: 'default',
    priority: 'high',
    channelId: 'default',
    ...(thread ? { threadId: thread } : {}),
  }));
}

/**
 * Tokens Expo says will never work again (app uninstalled / token revoked).
 * Tickets come back in the same order as the messages sent.
 */
export function deadTokensFromTickets(sentTo: string[], tickets: ExpoTicket[]): string[] {
  const dead: string[] = [];
  tickets.forEach((t, i) => {
    if (t?.status === 'error' && t.details?.error === 'DeviceNotRegistered' && sentTo[i]) dead.push(sentTo[i]);
  });
  return dead;
}
