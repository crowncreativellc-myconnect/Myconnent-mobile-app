import { annualSavingsPercent, introLine, periodLabel, priceLine, type DisplayProduct } from '../planDisplay';

const monthly: DisplayProduct = { price: 6.99, priceString: '$6.99', subscriptionPeriod: 'P1M', introPrice: null };
const annual: DisplayProduct = { price: 49.99, priceString: '$49.99', subscriptionPeriod: 'P1Y', introPrice: null };

describe('periodLabel', () => {
  it('formats ISO periods', () => {
    expect(periodLabel('P1M')).toBe('month');
    expect(periodLabel('P1Y')).toBe('year');
    expect(periodLabel('P1W')).toBe('week');
    expect(periodLabel('P3M')).toBe('3 months');
    expect(periodLabel(null)).toBeNull();
    expect(periodLabel('garbage')).toBeNull();
  });
});

describe('priceLine', () => {
  it('shows price per period', () => {
    expect(priceLine(monthly)).toBe('$6.99 / month');
    expect(priceLine(annual)).toBe('$49.99 / year');
  });
});

describe('introLine', () => {
  it('is null without an intro offer', () => {
    expect(introLine(monthly)).toBeNull();
  });

  it('describes a free trial', () => {
    const p = { ...annual, introPrice: { price: 0, priceString: '$0.00', periodNumberOfUnits: 7, periodUnit: 'DAY', cycles: 1 } };
    expect(introLine(p)).toBe('7-day free trial, then $49.99 / year');
  });

  it('describes a founding-member first-period price', () => {
    const p = { ...annual, introPrice: { price: 29.99, priceString: '$29.99', periodNumberOfUnits: 1, periodUnit: 'YEAR', cycles: 1 } };
    expect(introLine(p)).toBe('$29.99 for your first year, then $49.99 / year');
  });

  it('describes a multi-period discount', () => {
    const p = { ...monthly, introPrice: { price: 3.99, priceString: '$3.99', periodNumberOfUnits: 1, periodUnit: 'MONTH', cycles: 3 } };
    expect(introLine(p)).toBe('$3.99 / month for 3 months, then $6.99 / month');
  });
});

describe('annualSavingsPercent', () => {
  it('computes the saving of annual vs 12× monthly', () => {
    expect(annualSavingsPercent(6.99, 49.99)).toBe(40);
  });

  it('is null when there is no real saving or bad input', () => {
    expect(annualSavingsPercent(6.99, 83.88)).toBeNull();
    expect(annualSavingsPercent(0, 49.99)).toBeNull();
  });
});
