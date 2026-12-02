// Pure helpers that turn store products into paywall copy. Kept free of
// React Native imports so they can be unit-tested.

/** The fields of a RevenueCat PurchasesStoreProduct we display. */
export interface DisplayProduct {
  price: number;
  priceString: string;
  /** ISO 8601 duration, e.g. "P1M", "P1Y". */
  subscriptionPeriod: string | null;
  introPrice: {
    price: number;
    priceString: string;
    periodNumberOfUnits: number;
    /** DAY | WEEK | MONTH | YEAR */
    periodUnit: string;
    cycles: number;
  } | null;
}

const UNIT_WORDS: Record<string, [string, string]> = {
  D: ['day', 'days'],
  DAY: ['day', 'days'],
  W: ['week', 'weeks'],
  WEEK: ['week', 'weeks'],
  M: ['month', 'months'],
  MONTH: ['month', 'months'],
  Y: ['year', 'years'],
  YEAR: ['year', 'years'],
};

function plural(n: number, unit: string): string {
  const words = UNIT_WORDS[unit.toUpperCase()];
  if (!words) return `${n} ${unit.toLowerCase()}`;
  return `${n} ${n === 1 ? words[0] : words[1]}`;
}

/** "P1M" → "month", "P3M" → "3 months", "P1Y" → "year", "P1W" → "week". */
export function periodLabel(iso: string | null): string | null {
  const m = iso ? /^P(\d+)([DWMY])$/.exec(iso) : null;
  if (!m) return null;
  const n = Number(m[1]);
  return n === 1 ? UNIT_WORDS[m[2]][0] : plural(n, m[2]);
}

/** "$6.99 / month" */
export function priceLine(p: DisplayProduct): string {
  const period = periodLabel(p.subscriptionPeriod);
  return period ? `${p.priceString} / ${period}` : p.priceString;
}

/**
 * Describes an introductory offer, or null if there isn't one:
 *   free trial       → "7-day free trial, then $49.99 / year"
 *   discounted price → "$3.99 / month for 3 months, then $6.99 / month"
 */
export function introLine(p: DisplayProduct): string | null {
  const intro = p.introPrice;
  if (!intro) return null;
  const after = `then ${priceLine(p)}`;
  if (intro.price === 0) {
    const unit = UNIT_WORDS[intro.periodUnit.toUpperCase()]?.[0] ?? intro.periodUnit.toLowerCase();
    const total = intro.periodNumberOfUnits * Math.max(intro.cycles, 1);
    return `${total}-${unit} free trial, ${after}`;
  }
  const unitWord = UNIT_WORDS[intro.periodUnit.toUpperCase()]?.[0] ?? intro.periodUnit.toLowerCase();
  const each = intro.periodNumberOfUnits === 1 ? unitWord : plural(intro.periodNumberOfUnits, intro.periodUnit);
  const cycles = Math.max(intro.cycles, 1);
  const span = plural(intro.periodNumberOfUnits * cycles, intro.periodUnit);
  return cycles === 1 && intro.periodNumberOfUnits === 1
    ? `${intro.priceString} for your first ${unitWord}, ${after}`
    : `${intro.priceString} / ${each} for ${span}, ${after}`;
}

/** Whole-percent saving of an annual price versus 12 × monthly, or null if none. */
export function annualSavingsPercent(monthlyPrice: number, annualPrice: number): number | null {
  if (!(monthlyPrice > 0) || !(annualPrice > 0)) return null;
  const pct = Math.round((1 - annualPrice / (monthlyPrice * 12)) * 100);
  return pct >= 5 ? pct : null;
}
