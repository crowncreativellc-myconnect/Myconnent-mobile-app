import {
  applyNudge,
  canTransition,
  CIRCLE_GOAL,
  CircleInvite,
  dedupePeople,
  inviteContactLabel,
  isValidPhone,
  normalizePhone,
  personKey,
  renderTextInvite,
  DEFAULT_INVITE_MESSAGE,
  describeInviteStatus,
  formatTimeAgo,
  getCircleProgress,
  getNudgeButtonState,
  getNudgeEligibility,
  InvalidInviteTransitionError,
  markInviteJoined,
  markInviteReadded,
  markInviteRemoved,
  markInviteSent,
  MAX_NUDGES,
  NudgeNotAllowedError,
  NUDGE_COOLDOWN_MS,
  parseInviteInput,
  renderInviteMessage,
  validateInviteMessage,
} from '../circleInvites';

const HOUR = 60 * 60 * 1000;
const T0 = new Date('2026-11-18T12:00:00Z');
const at = (msAfterT0: number) => new Date(T0.getTime() + msAfterT0);

function invite(overrides: Partial<CircleInvite> = {}): CircleInvite {
  return {
    id: 'inv-1',
    inviter_id: 'user-a',
    invitee_name: 'Sam Rivera',
    invitee_email: 'sam@example.com',
    invitee_phone: null,
    channel: 'email',
    token: '0123456789abcdef0123456789abcdef',
    status: 'draft',
    invited_at: null,
    joined_user_id: null,
    joined_at: null,
    nudge_count: 0,
    last_nudged_at: null,
    created_at: T0.toISOString(),
    ...overrides,
  };
}

const sent = (overrides: Partial<CircleInvite> = {}) =>
  invite({ status: 'pending', invited_at: T0.toISOString(), ...overrides });

// ─── Status transitions ──────────────────────────────────────────────────────

describe('invite status transitions', () => {
  it('draft → pending records when it was sent', () => {
    const next = markInviteSent(invite(), T0);
    expect(next.status).toBe('pending');
    expect(next.invited_at).toBe(T0.toISOString());
  });

  it('pending → joined records who joined and when', () => {
    const next = markInviteJoined(sent(), 'user-b', at(2 * HOUR));
    expect(next.status).toBe('joined');
    expect(next.joined_user_id).toBe('user-b');
    expect(next.joined_at).toBe(at(2 * HOUR).toISOString());
  });

  it('does not mutate the original invite', () => {
    const original = invite();
    markInviteSent(original, T0);
    expect(original.status).toBe('draft');
  });

  it('cannot join an invite that was never sent', () => {
    expect(() => markInviteJoined(invite(), 'user-b')).toThrow(InvalidInviteTransitionError);
  });

  it('cannot re-send a pending or joined invite', () => {
    expect(() => markInviteSent(sent())).toThrow(InvalidInviteTransitionError);
    expect(() => markInviteSent(sent({ status: 'joined' }))).toThrow(InvalidInviteTransitionError);
  });

  it('cannot move a joined invite back to pending', () => {
    expect(canTransition('joined', 'pending')).toBe(false);
  });

  it('any active invite can be removed', () => {
    for (const status of ['draft', 'pending', 'joined'] as const) {
      expect(markInviteRemoved(invite({ status })).status).toBe('removed');
    }
  });

  it('a removed person can be re-added as a draft, keeping nudge history', () => {
    const removed = invite({ status: 'removed', nudge_count: 2, last_nudged_at: T0.toISOString() });
    const readded = markInviteReadded(removed);
    expect(readded.status).toBe('draft');
    expect(readded.nudge_count).toBe(2);
  });

  it('a removed invite cannot jump straight to pending or joined', () => {
    expect(canTransition('removed', 'pending')).toBe(false);
    expect(canTransition('removed', 'joined')).toBe(false);
  });
});

// ─── Nudge limits ────────────────────────────────────────────────────────────

describe('nudge limits', () => {
  it('only pending invites can be nudged', () => {
    for (const status of ['draft', 'joined', 'removed'] as const) {
      expect(getNudgeEligibility(invite({ status }), at(48 * HOUR))).toEqual({
        allowed: false,
        reason: 'not_pending',
      });
    }
  });

  it('is blocked for 24h after the original invite', () => {
    const result = getNudgeEligibility(sent(), at(23 * HOUR));
    expect(result).toEqual({ allowed: false, reason: 'cooldown', nextAllowedAt: at(NUDGE_COOLDOWN_MS) });
  });

  it('is allowed exactly 24h after the original invite', () => {
    expect(getNudgeEligibility(sent(), at(NUDGE_COOLDOWN_MS)).allowed).toBe(true);
  });

  it('is blocked for 24h after the previous nudge', () => {
    const nudged = sent({ nudge_count: 1, last_nudged_at: at(30 * HOUR).toISOString() });
    expect(getNudgeEligibility(nudged, at(53 * HOUR))).toMatchObject({ allowed: false, reason: 'cooldown' });
    expect(getNudgeEligibility(nudged, at(54 * HOUR)).allowed).toBe(true);
  });

  it(`allows at most ${MAX_NUDGES} nudges per person`, () => {
    let current = sent();
    for (let n = 1; n <= MAX_NUDGES; n++) {
      current = applyNudge(current, at(n * 25 * HOUR));
      expect(current.nudge_count).toBe(n);
    }
    expect(getNudgeEligibility(current, at(1000 * HOUR))).toEqual({ allowed: false, reason: 'max_reached' });
    expect(() => applyNudge(current, at(1000 * HOUR))).toThrow(NudgeNotAllowedError);
  });

  it('applyNudge records the count and time', () => {
    const next = applyNudge(sent(), at(25 * HOUR));
    expect(next.nudge_count).toBe(1);
    expect(next.last_nudged_at).toBe(at(25 * HOUR).toISOString());
  });

  it('applyNudge throws with the block reason', () => {
    try {
      applyNudge(sent(), at(HOUR));
      throw new Error('expected applyNudge to throw');
    } catch (err) {
      expect(err).toBeInstanceOf(NudgeNotAllowedError);
      expect((err as NudgeNotAllowedError).reason).toBe('cooldown');
    }
  });

  it('removing and re-adding does not reset the nudge limit', () => {
    const maxed = sent({ nudge_count: MAX_NUDGES, last_nudged_at: T0.toISOString() });
    const back = markInviteSent(markInviteReadded(markInviteRemoved(maxed)), at(HOUR));
    expect(getNudgeEligibility(back, at(100 * HOUR))).toEqual({ allowed: false, reason: 'max_reached' });
  });
});

describe('nudge button state', () => {
  it('has no button for drafts or joined people', () => {
    expect(getNudgeButtonState(invite())).toBeNull();
    expect(getNudgeButtonState(invite({ status: 'joined' }))).toBeNull();
  });

  it('is enabled when a nudge is allowed', () => {
    expect(getNudgeButtonState(sent(), at(25 * HOUR))).toEqual({ label: 'Nudge', enabled: true });
  });

  it('shows "Nudged <time>" after nudging', () => {
    const nudged = sent({ nudge_count: 1, last_nudged_at: at(25 * HOUR).toISOString() });
    expect(getNudgeButtonState(nudged, at(27 * HOUR))).toEqual({ label: 'Nudged 2h ago', enabled: false });
  });

  it('is disabled right after the original invite', () => {
    expect(getNudgeButtonState(sent(), at(HOUR))).toEqual({ label: 'Nudge in 23h', enabled: false });
  });
});

// ─── Progress & labels ───────────────────────────────────────────────────────

describe('circle progress', () => {
  it('counts joined out of the goal and ignores removed people', () => {
    const p = getCircleProgress([
      invite({ id: '1', status: 'joined' }),
      invite({ id: '2', status: 'pending' }),
      invite({ id: '3', status: 'removed' }),
    ]);
    expect(p.joinedLabel).toBe(`1 of ${CIRCLE_GOAL} joined`);
    expect(p.active).toBe(2);
    expect(p.needsMorePeople).toBe(true);
    expect(p.peopleStillNeeded).toBe(1);
  });

  it('grows the target past the goal when they add more people', () => {
    const five = ['1', '2', '3', '4', '5'].map((id) => invite({ id, status: 'pending' }));
    const p = getCircleProgress(five);
    expect(p.joinedLabel).toBe('0 of 5 joined');
    expect(p.needsMorePeople).toBe(false);
  });

  it('drafts count toward the circle (the "finish your circle" prompt is about people, not sends)', () => {
    const p = getCircleProgress(['1', '2', '3'].map((id) => invite({ id })));
    expect(p.drafts).toBe(3);
    expect(p.needsMorePeople).toBe(false);
  });

  it('an empty circle needs 3 people', () => {
    expect(getCircleProgress([])).toMatchObject({ active: 0, peopleStillNeeded: 3, joinedLabel: '0 of 3 joined' });
  });
});

describe('labels', () => {
  it('formats elapsed time', () => {
    expect(formatTimeAgo(T0.toISOString(), at(30 * 1000))).toBe('just now');
    expect(formatTimeAgo(T0.toISOString(), at(5 * 60 * 1000))).toBe('5m ago');
    expect(formatTimeAgo(T0.toISOString(), at(3 * HOUR))).toBe('3h ago');
    expect(formatTimeAgo(T0.toISOString(), at(50 * HOUR))).toBe('2d ago');
  });

  it('describes each status', () => {
    expect(describeInviteStatus(invite({ status: 'joined' }))).toBe('Joined');
    expect(describeInviteStatus(sent(), at(4 * HOUR))).toBe('Invited 4h ago');
    expect(describeInviteStatus(invite())).toBe('Not invited yet');
  });
});

// ─── Messages, links, people ─────────────────────────────────────────────────

describe('invite message', () => {
  const link = 'exp://192.168.1.5:8081/--/invite/abc';

  it('replaces the link placeholder', () => {
    expect(renderInviteMessage(DEFAULT_INVITE_MESSAGE, link)).toBe(
      `Hey! I just joined MyKonnect and added you to my Circle of Trust. Join me here: ${link}`,
    );
  });

  it('appends the link if the user deleted the placeholder', () => {
    expect(renderInviteMessage('Join me!', link)).toBe(`Join me!\n\n${link}`);
  });

  it('rejects empty and overly long messages', () => {
    expect(validateInviteMessage('   ')).not.toBeNull();
    expect(validateInviteMessage('x'.repeat(601))).not.toBeNull();
    expect(validateInviteMessage(DEFAULT_INVITE_MESSAGE)).toBeNull();
  });
});

describe('parseInviteInput', () => {
  const token = '0123456789abcdef0123456789abcdef';

  it('reads a token out of an Expo Go link', () => {
    expect(parseInviteInput(`exp://192.168.1.5:8081/--/invite/${token}`)).toEqual({ kind: 'token', value: token });
  });

  it('reads a token out of an https link with a query string', () => {
    expect(parseInviteInput(`https://example.com/invite/${token.toUpperCase()}?x=1`)).toEqual({ kind: 'token', value: token });
  });

  it('accepts a personal invite code, case-insensitively', () => {
    expect(parseInviteInput(' k7hxpmq3 ')).toEqual({ kind: 'code', value: 'K7HXPMQ3' });
  });

  it('rejects junk and codes with confusable characters', () => {
    expect(parseInviteInput('')).toBeNull();
    expect(parseInviteInput('hello')).toBeNull();
    expect(parseInviteInput('K7HXPMQO')).toBeNull(); // contains O
  });
});

describe('dedupePeople', () => {
  it('normalises emails, drops invalid ones and duplicates', () => {
    expect(
      dedupePeople([
        { name: 'Sam', email: ' Sam@Example.com ' },
        { name: 'Sam again', email: 'sam@example.com' },
        { name: 'Nope', email: 'not-an-email' },
        { name: '', email: 'jo@example.com' },
      ]),
    ).toEqual([
      { name: 'Sam', email: 'sam@example.com' },
      { name: 'jo@example.com', email: 'jo@example.com' },
    ]);
  });
});

describe('phone numbers', () => {
  it('normalises to digits, keeping a leading +', () => {
    expect(normalizePhone('(555) 123-4567')).toBe('5551234567');
    expect(normalizePhone(' +1 (555) 123-4567 ')).toBe('+15551234567');
  });

  it('accepts 7–15 digits only', () => {
    expect(isValidPhone('555-1234')).toBe(true);
    expect(isValidPhone('+44 20 7946 0958')).toBe(true);
    expect(isValidPhone('12345')).toBe(false);
    expect(isValidPhone('call me')).toBe(false);
  });

  it('keys people by email first, then phone', () => {
    expect(personKey({ email: 'Sam@Example.com', phone: '555 123 4567' })).toBe('e:sam@example.com');
    expect(personKey({ phone: '(555) 123-4567' })).toBe('p:5551234567');
    expect(personKey({ email: 'nope', phone: 'x' })).toBe('');
  });
});

describe('dedupePeople with phones', () => {
  it('keeps phone-only people and drops people with neither', () => {
    expect(
      dedupePeople([
        { name: 'Ana', phone: '(555) 123-4567' },
        { name: 'Nobody', email: 'not-an-email', phone: '12' },
      ]),
    ).toEqual([{ name: 'Ana', email: undefined, phone: '5551234567' }]);
  });

  it('treats the same phone (any formatting) as a duplicate', () => {
    expect(
      dedupePeople([
        { name: 'Ana', phone: '555-123-4567' },
        { name: 'Ana again', phone: '(555) 1234567' },
      ]),
    ).toHaveLength(1);
  });

  it('treats a shared email or phone across entries as the same person', () => {
    expect(
      dedupePeople([
        { name: 'Sam', email: 'sam@example.com', phone: '5551234567' },
        { name: 'Sam mobile', phone: '555 123 4567' },
      ]),
    ).toHaveLength(1);
  });
});

describe('text invites', () => {
  const link = 'myconnect://invite/0123456789abcdef0123456789abcdef';

  it('fills the link and explains the paste fallback', () => {
    const text = renderTextInvite(DEFAULT_INVITE_MESSAGE, link);
    expect(text).toContain(link);
    expect(text).toContain('I was invited by someone');
    expect(text).not.toContain('Get it here');
  });

  it('adds the download link when configured', () => {
    expect(renderTextInvite('Join me: [invite link]', link, 'https://testflight.apple.com/join/ABC')).toContain(
      'Get it here: https://testflight.apple.com/join/ABC',
    );
  });

  it('can be pasted into "I was invited" and still resolves the invite', () => {
    expect(parseInviteInput(renderTextInvite(DEFAULT_INVITE_MESSAGE, link, 'https://testflight.apple.com/join/ABC'))).toEqual({
      kind: 'token',
      value: '0123456789abcdef0123456789abcdef',
    });
  });

  it('labels people by email, else phone', () => {
    expect(inviteContactLabel({ invitee_email: null, invitee_phone: '5551234567' })).toBe('5551234567');
    expect(inviteContactLabel({ invitee_email: 'a@b.co', invitee_phone: '5551234567' })).toBe('a@b.co');
  });
});
