// ─── Circle of Trust invites ─────────────────────────────────────────────────
// Pure rules for circle invites: status transitions, nudge limits, progress and
// display labels. No React / Expo / Supabase imports so it can be unit-tested
// in plain Node. The same nudge limits are enforced server-side in
// supabase/migrations/20261118_circle_invites.sql (claim_circle_nudge) — keep
// the two in sync.
// ─────────────────────────────────────────────────────────────────────────────

export type CircleInviteStatus = 'draft' | 'pending' | 'joined' | 'removed';

export interface CircleInvite {
  id: string;
  inviter_id: string;
  invitee_name: string;
  invitee_email: string;
  token: string;
  status: CircleInviteStatus;
  invited_at: string | null;
  joined_user_id: string | null;
  joined_at: string | null;
  nudge_count: number;
  last_nudged_at: string | null;
  created_at: string;
}

export interface CirclePerson {
  name: string;
  email: string;
}

export const CIRCLE_GOAL = 3;
export const MAX_NUDGES = 3;
export const NUDGE_COOLDOWN_MS = 24 * 60 * 60 * 1000;
export const MAX_INVITE_MESSAGE_LENGTH = 600;

export const INVITE_LINK_PLACEHOLDER = '[invite link]';
export const DEFAULT_INVITE_MESSAGE =
  `Hey! I just joined MyKonnect and added you to my Circle of Trust. Join me here: ${INVITE_LINK_PLACEHOLDER}`;

// ─── Email helpers ───────────────────────────────────────────────────────────

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

export function isValidEmail(raw: string): boolean {
  return EMAIL_RE.test(normalizeEmail(raw));
}

/** Drops invalid emails and duplicates (case-insensitive), keeping the first name seen. */
export function dedupePeople(people: CirclePerson[]): CirclePerson[] {
  const seen = new Set<string>();
  const out: CirclePerson[] = [];
  for (const p of people) {
    const email = normalizeEmail(p.email);
    if (!isValidEmail(email) || seen.has(email)) continue;
    seen.add(email);
    out.push({ name: p.name.trim() || email, email });
  }
  return out;
}

// ─── Status transitions ──────────────────────────────────────────────────────

const TRANSITIONS: Record<CircleInviteStatus, readonly CircleInviteStatus[]> = {
  draft: ['pending', 'removed'],
  pending: ['joined', 'removed'],
  joined: ['removed'],
  removed: ['draft'],
};

export function canTransition(from: CircleInviteStatus, to: CircleInviteStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

export class InvalidInviteTransitionError extends Error {
  constructor(public from: CircleInviteStatus, public to: CircleInviteStatus) {
    super(`Cannot move a circle invite from "${from}" to "${to}"`);
    this.name = 'InvalidInviteTransitionError';
  }
}

function assertTransition(invite: CircleInvite, to: CircleInviteStatus): void {
  if (!canTransition(invite.status, to)) {
    throw new InvalidInviteTransitionError(invite.status, to);
  }
}

/** draft → pending: the invite email went out. */
export function markInviteSent(invite: CircleInvite, now: Date = new Date()): CircleInvite {
  assertTransition(invite, 'pending');
  return { ...invite, status: 'pending', invited_at: now.toISOString() };
}

/** pending → joined: the invitee signed up / accepted. */
export function markInviteJoined(
  invite: CircleInvite,
  joinedUserId: string,
  now: Date = new Date(),
): CircleInvite {
  assertTransition(invite, 'joined');
  return {
    ...invite,
    status: 'joined',
    joined_user_id: joinedUserId,
    joined_at: now.toISOString(),
  };
}

/** any active state → removed. */
export function markInviteRemoved(invite: CircleInvite): CircleInvite {
  assertTransition(invite, 'removed');
  return { ...invite, status: 'removed' };
}

/**
 * removed → draft: the person was added back. Nudge history is kept on
 * purpose so removing and re-adding can't reset the nudge limit.
 */
export function markInviteReadded(invite: CircleInvite): CircleInvite {
  assertTransition(invite, 'draft');
  return { ...invite, status: 'draft' };
}

// ─── Nudges ──────────────────────────────────────────────────────────────────

export type NudgeBlockReason = 'not_pending' | 'max_reached' | 'cooldown';

export type NudgeEligibility =
  | { allowed: true }
  | { allowed: false; reason: NudgeBlockReason; nextAllowedAt?: Date };

/**
 * A nudge is allowed when the invite is pending, fewer than MAX_NUDGES have
 * been sent, and at least 24h have passed since the last email to that person
 * (the last nudge, or the original invite if there has been no nudge yet).
 */
export function getNudgeEligibility(
  invite: CircleInvite,
  now: Date = new Date(),
): NudgeEligibility {
  if (invite.status !== 'pending') return { allowed: false, reason: 'not_pending' };
  if (invite.nudge_count >= MAX_NUDGES) return { allowed: false, reason: 'max_reached' };

  const lastContact = invite.last_nudged_at ?? invite.invited_at;
  if (lastContact) {
    const nextAllowedAt = new Date(new Date(lastContact).getTime() + NUDGE_COOLDOWN_MS);
    if (now.getTime() < nextAllowedAt.getTime()) {
      return { allowed: false, reason: 'cooldown', nextAllowedAt };
    }
  }
  return { allowed: true };
}

export class NudgeNotAllowedError extends Error {
  constructor(public reason: NudgeBlockReason) {
    super(`Nudge not allowed: ${reason}`);
    this.name = 'NudgeNotAllowedError';
  }
}

/** Records a nudge, or throws NudgeNotAllowedError if the limits forbid it. */
export function applyNudge(invite: CircleInvite, now: Date = new Date()): CircleInvite {
  const eligibility = getNudgeEligibility(invite, now);
  if (!eligibility.allowed) throw new NudgeNotAllowedError(eligibility.reason);
  return {
    ...invite,
    nudge_count: invite.nudge_count + 1,
    last_nudged_at: now.toISOString(),
  };
}

export interface NudgeButtonState {
  label: string;
  enabled: boolean;
}

/** What the Nudge button on Home should show. `null` → no button at all. */
export function getNudgeButtonState(
  invite: CircleInvite,
  now: Date = new Date(),
): NudgeButtonState | null {
  if (invite.status !== 'pending') return null;
  const eligibility = getNudgeEligibility(invite, now);
  if (eligibility.allowed) return { label: 'Nudge', enabled: true };
  if (invite.last_nudged_at) {
    return { label: `Nudged ${formatTimeAgo(invite.last_nudged_at, now)}`, enabled: false };
  }
  // Within 24h of the original invite and never nudged: say when it unlocks.
  if (eligibility.reason === 'cooldown' && eligibility.nextAllowedAt) {
    return { label: `Nudge in ${formatTimeUntil(eligibility.nextAllowedAt, now)}`, enabled: false };
  }
  return { label: 'Nudge', enabled: false };
}

// ─── Progress ────────────────────────────────────────────────────────────────

export interface CircleProgress {
  /** Everyone not removed (drafts + invited + joined). */
  active: number;
  drafts: number;
  pending: number;
  joined: number;
  /** Denominator for "X of Y joined" — the goal, or more if they added more. */
  target: number;
  joinedLabel: string;
  /** True until they have CIRCLE_GOAL people in their circle. */
  needsMorePeople: boolean;
  peopleStillNeeded: number;
}

export function getCircleProgress(invites: CircleInvite[]): CircleProgress {
  let drafts = 0;
  let pending = 0;
  let joined = 0;
  for (const i of invites) {
    if (i.status === 'draft') drafts++;
    else if (i.status === 'pending') pending++;
    else if (i.status === 'joined') joined++;
  }
  const active = drafts + pending + joined;
  const target = Math.max(CIRCLE_GOAL, active);
  return {
    active,
    drafts,
    pending,
    joined,
    target,
    joinedLabel: `${joined} of ${target} joined`,
    needsMorePeople: active < CIRCLE_GOAL,
    peopleStillNeeded: Math.max(0, CIRCLE_GOAL - active),
  };
}

// ─── Display ─────────────────────────────────────────────────────────────────

export function formatTimeAgo(iso: string, now: Date = new Date()): string {
  const diffMs = Math.max(0, now.getTime() - new Date(iso).getTime());
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

/** "5h", "45m" — rounded up so it never says "0m" before the time has passed. */
export function formatTimeUntil(target: Date, now: Date = new Date()): string {
  const mins = Math.max(1, Math.ceil((target.getTime() - now.getTime()) / 60_000));
  if (mins < 60) return `${mins}m`;
  return `${Math.ceil(mins / 60)}h`;
}

export function describeInviteStatus(invite: CircleInvite, now: Date = new Date()): string {
  switch (invite.status) {
    case 'joined':
      return 'Joined';
    case 'pending':
      return invite.invited_at ? `Invited ${formatTimeAgo(invite.invited_at, now)}` : 'Invited';
    case 'draft':
      return 'Not invited yet';
    case 'removed':
      return 'Removed';
  }
}

// ─── Invite message & links ──────────────────────────────────────────────────

/** Substitutes the personal link; appends it if the user deleted the placeholder. */
export function renderInviteMessage(template: string, link: string): string {
  const text = template.trim();
  if (text.includes(INVITE_LINK_PLACEHOLDER)) {
    return text.split(INVITE_LINK_PLACEHOLDER).join(link);
  }
  return `${text}\n\n${link}`;
}

export function validateInviteMessage(template: string): string | null {
  const text = template.trim();
  if (!text) return 'Write a short message to go with your invite.';
  if (text.length > MAX_INVITE_MESSAGE_LENGTH) {
    return `Keep it under ${MAX_INVITE_MESSAGE_LENGTH} characters.`;
  }
  return null;
}

export type ParsedInvite = { kind: 'token'; value: string } | { kind: 'code'; value: string };

const TOKEN_RE = /^[0-9a-f]{32}$/i;
const CODE_RE = /^[A-HJKMNP-TV-Z2-9]{8}$/;

/**
 * Accepts a full invite link (any scheme, e.g. exp://…/--/invite/abc or
 * https://…/invite/abc), a bare 32-char invite token, or an 8-char personal
 * invite code.
 */
export function parseInviteInput(raw: string): ParsedInvite | null {
  let value = raw.trim();
  if (!value) return null;
  const fromLink = value.match(/\/invite\/([^/?#\s]+)/i);
  if (fromLink?.[1]) value = fromLink[1];
  if (TOKEN_RE.test(value)) return { kind: 'token', value: value.toLowerCase() };
  const upper = value.toUpperCase();
  if (CODE_RE.test(upper)) return { kind: 'code', value: upper };
  return null;
}
