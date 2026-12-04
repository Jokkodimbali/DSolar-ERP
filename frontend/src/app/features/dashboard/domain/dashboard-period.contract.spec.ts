import { describe, expect, it } from 'vitest';
import { aggregatePeriodWeeks, parsePeriod } from './dashboard-period.contract';

const month = '2028-02';
const response = {
  month,
  currency: 'XOF',
  basis: 'NET_ISSUED_INVOICES_AND_RECORDED_PAYMENTS',
  comparison: 'PREVIOUS_CALENDAR_MONTH',
  revenue: '0.00',
  collected: '0.00',
  orders: 0,
  variations: { revenue: null, collected: null, orders: null },
  days: Array.from({ length: 29 }, (_, index) => ({
    day: index + 1,
    revenue: '0.00',
    orders: 0,
  })),
};

describe('Statistiques par période', () => {
  it('accepte un mois bissextile et une comparaison indisponible', () => {
    expect(parsePeriod(response, month).days).toHaveLength(29);
    expect(parsePeriod(response, month).variations.revenue).toBeNull();
  });

  it('rejette les dates, montants et compteurs incohérents', () => {
    expect(() => parsePeriod(response, '2028-03')).toThrow();
    expect(() => parsePeriod({ ...response, revenue: 100 }, month)).toThrow();
    expect(() => parsePeriod({ ...response, orders: -1 }, month)).toThrow();
    expect(() => parsePeriod({ ...response, days: response.days.slice(1) }, month)).toThrow();
  });

  it('regroupe les montants exacts par semaine sans perte de centimes', () => {
    const days = [
      { day: 1, revenue: '99999999999999.99', orders: 1 },
      { day: 2, revenue: '0.01', orders: 2 },
      ...Array.from({ length: 6 }, (_, index) => ({ day: index + 3, revenue: '0.00', orders: 0 })),
      { day: 9, revenue: '-12.35', orders: 1 },
    ];

    expect(aggregatePeriodWeeks(month, days)).toEqual([
      { label: '1–6', startDay: 1, endDay: 6, revenue: '100000000000000.00', orders: 3 },
      { label: '7–9', startDay: 7, endDay: 9, revenue: '-12.35', orders: 1 },
    ]);
  });
});
