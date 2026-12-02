import {
  affectedUserIds,
  effectiveTier,
  isAuthorizedWebhook,
  subscriptionStateFromEntitlements,
} from '../subscriptionTier';

const NOW = new Date('2027-01-15T12:00:00Z');
const FUTURE = '2027-02-15T12:00:00Z';
const PAST = '2027-01-01T00:00:00Z';
const U1 = '11111111-2222-4333-8444-555555555555';
const U2 = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';

describe('subscriptionStateFromEntitlements', () => {
  it('is free with no entitlements', () => {
    expect(subscriptionStateFromEntitlements(undefined, NOW)).toEqual({ tier: 'free', expiresAt: null, productId: null });
    expect(subscriptionStateFromEntitlements({}, NOW).tier).toBe('free');
  });

  it('grants premium for an active premium entitlement', () => {
    const s = subscriptionStateFromEntitlements(
      { premium: { expires_date: FUTURE, product_identifier: 'mykonnect_premium_annual' } },
      NOW,
    );
    expect(s).toEqual({ tier: 'premium', expiresAt: FUTURE, productId: 'mykonnect_premium_annual' });
  });

  it('ignores expired entitlements', () => {
    expect(subscriptionStateFromEntitlements({ premium: { expires_date: PAST } }, NOW).tier).toBe('free');
  });

  it('treats a null expiry as never expiring (lifetime / promo)', () => {
    const s = subscriptionStateFromEntitlements({ premium: { expires_date: null } }, NOW);
    expect(s.tier).toBe('premium');
    expect(s.expiresAt).toBeNull();
  });

  it('picks the highest tier when several are active', () => {
    const s = subscriptionStateFromEntitlements(
      { premium: { expires_date: FUTURE }, corporate: { expires_date: '2027-12-01T00:00:00Z' } },
      NOW,
    );
    expect(s.tier).toBe('corporate');
    expect(s.expiresAt).toBe('2027-12-01T00:00:00Z');
  });

  it('ignores unknown entitlement ids and bad dates', () => {
    expect(subscriptionStateFromEntitlements({ gold: { expires_date: FUTURE } }, NOW).tier).toBe('free');
    expect(subscriptionStateFromEntitlements({ premium: { expires_date: 'not a date' } }, NOW).tier).toBe('free');
  });
});

describe('effectiveTier', () => {
  it('honours an unexpired paid tier', () => {
    expect(effectiveTier('premium', FUTURE, NOW)).toBe('premium');
    expect(effectiveTier('corporate', null, NOW)).toBe('corporate');
  });

  it('downgrades a lapsed plan even if the webhook never arrived', () => {
    expect(effectiveTier('premium', PAST, NOW)).toBe('free');
  });

  it('treats missing or unknown values as free', () => {
    expect(effectiveTier(undefined, undefined, NOW)).toBe('free');
    expect(effectiveTier('free', FUTURE, NOW)).toBe('free');
    expect(effectiveTier('platinum', FUTURE, NOW)).toBe('free');
  });
});

describe('affectedUserIds', () => {
  it('collects account ids from every field, including transfers', () => {
    const ids = affectedUserIds({
      app_user_id: U1,
      original_app_user_id: U1,
      aliases: [U1, '$RCAnonymousID:abc123'],
      transferred_from: [U2.toUpperCase()],
      transferred_to: [U1],
    });
    expect(ids.sort()).toEqual([U1, U2].sort());
  });

  it('drops anonymous and malformed ids', () => {
    expect(affectedUserIds({ app_user_id: '$RCAnonymousID:abc', aliases: ['not-a-uuid'] })).toEqual([]);
  });
});

describe('isAuthorizedWebhook', () => {
  it('accepts the raw secret or a Bearer secret', () => {
    expect(isAuthorizedWebhook('s3cret-value', 's3cret-value')).toBe(true);
    expect(isAuthorizedWebhook('Bearer s3cret-value', 's3cret-value')).toBe(true);
  });

  it('rejects wrong, missing or unconfigured secrets', () => {
    expect(isAuthorizedWebhook('s3cret-valuX', 's3cret-value')).toBe(false);
    expect(isAuthorizedWebhook('short', 's3cret-value')).toBe(false);
    expect(isAuthorizedWebhook(null, 's3cret-value')).toBe(false);
    expect(isAuthorizedWebhook('anything', undefined)).toBe(false);
    expect(isAuthorizedWebhook('', '')).toBe(false);
  });
});
