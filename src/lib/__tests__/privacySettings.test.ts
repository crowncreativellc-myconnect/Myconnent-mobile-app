import { readFileSync } from 'fs';
import { join } from 'path';
import { PRIVACY_SETTINGS, SHOUT_SETTING, optionFor, isValidOption } from '../privacySettings';

const migration = readFileSync(
  join(__dirname, '../../../supabase/migrations/20261123_privacy_settings.sql'),
  'utf8',
);

describe('privacy settings', () => {
  it.each(PRIVACY_SETTINGS.map((d) => [d.key, d] as const))('%s options match the database CHECK constraint', (key, def) => {
    const check = migration.match(new RegExp(`CHECK \\(${key} IN \\(([^)]*)\\)\\)`));
    expect(check).not.toBeNull();
    const dbValues = check![1].split(',').map((v) => v.trim().replace(/'/g, ''));
    expect(def.options.map((o) => o.value).sort()).toEqual(dbValues.sort());
  });

  it.each(PRIVACY_SETTINGS.map((d) => [d.key, d] as const))('%s default matches the database default', (key, def) => {
    expect(migration).toMatch(new RegExp(`${key} text NOT NULL DEFAULT '${def.defaultValue}'`));
  });

  it('falls back to the default option for missing or unknown values', () => {
    expect(optionFor(SHOUT_SETTING, undefined).value).toBe('anyone');
    expect(optionFor(SHOUT_SETTING, 'bogus' as never).value).toBe('anyone');
    expect(optionFor(SHOUT_SETTING, 'circle').label).toBe('My circle only');
  });

  it('validates option values', () => {
    expect(isValidOption(SHOUT_SETTING, 'nobody')).toBe(true);
    expect(isValidOption(SHOUT_SETTING, 'everyone')).toBe(false);
  });
});
