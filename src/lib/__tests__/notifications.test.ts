import {
  NOTIFICATION_PREF_DEFAULTS,
  resolveNotificationPrefs,
  routeForNotification,
} from '../notificationPrefs';
import { buildExpoMessages, deadTokensFromTickets } from '../../../supabase/functions/_shared/push';

describe('resolveNotificationPrefs', () => {
  it('uses defaults when nothing is stored (points off, everything else on)', () => {
    expect(resolveNotificationPrefs(undefined)).toEqual(NOTIFICATION_PREF_DEFAULTS);
    expect(resolveNotificationPrefs({}).pointsEarned).toBe(false);
    expect(resolveNotificationPrefs({}).messages).toBe(true);
  });

  it('applies stored booleans and ignores junk', () => {
    const p = resolveNotificationPrefs({ messages: false, pointsEarned: true, shoutMatched: 'no', bogus: true });
    expect(p.messages).toBe(false);
    expect(p.pointsEarned).toBe(true);
    expect(p.shoutMatched).toBe(true);
    expect('bogus' in p).toBe(false);
    expect(resolveNotificationPrefs([true])).toEqual(NOTIFICATION_PREF_DEFAULTS);
  });
});

describe('routeForNotification', () => {
  it('opens the chat for a message', () => {
    expect(routeForNotification({ type: 'chat_message', shout_id: 's1' })).toEqual({
      pathname: '/(app)/chat',
      params: { shoutId: 's1' },
    });
  });

  it('opens the shout for matches and accepts', () => {
    expect(routeForNotification({ type: 'shout_match', shout_id: 's1' })?.params).toEqual({ id: 's1' });
    expect(routeForNotification({ type: 'shout_accepted' })).toBeNull();
  });

  it('opens the Circle tab for circle events', () => {
    expect(routeForNotification({ type: 'circle_request' })?.pathname).toBe('/(app)/connections');
    expect(routeForNotification({ type: 'circle_joined' })?.pathname).toBe('/(app)/connections');
  });

  it('opens your profile for reviews and tier upgrades', () => {
    expect(routeForNotification({ type: 'review_received' })?.pathname).toBe('/(app)/profile');
    expect(routeForNotification({ type: 'trust_tier_upgrade' })?.pathname).toBe('/(app)/profile');
  });

  it('ignores unknown or missing types', () => {
    expect(routeForNotification({ type: 'nope' })).toBeNull();
    expect(routeForNotification(undefined)).toBeNull();
  });
});

describe('buildExpoMessages', () => {
  const n = { id: 'n1', title: 'Sam', body: 'Hi!', data: { type: 'chat_message', chat_id: 'c1', shout_id: 's1' } };

  it('makes one message per unique device and tags it with the notification id', () => {
    const msgs = buildExpoMessages(['A', 'B', 'A'], n);
    expect(msgs.map((m) => m.to)).toEqual(['A', 'B']);
    expect(msgs[0].data).toEqual({ ...n.data, notification_id: 'n1' });
    expect(msgs[0].threadId).toBe('chat-c1');
    expect(msgs[0].channelId).toBe('default');
  });

  it('threads by shout, then type', () => {
    expect(buildExpoMessages(['A'], { ...n, data: { type: 'shout_match', shout_id: 's9' } })[0].threadId).toBe('shout-s9');
    expect(buildExpoMessages(['A'], { ...n, data: { type: 'points_earned' } })[0].threadId).toBe('points_earned');
  });
});

describe('deadTokensFromTickets', () => {
  it('returns only tokens Expo says are no longer registered', () => {
    const dead = deadTokensFromTickets(
      ['A', 'B', 'C'],
      [
        { status: 'ok', id: '1' },
        { status: 'error', details: { error: 'DeviceNotRegistered' } },
        { status: 'error', details: { error: 'MessageRateExceeded' } },
      ],
    );
    expect(dead).toEqual(['B']);
  });
});
