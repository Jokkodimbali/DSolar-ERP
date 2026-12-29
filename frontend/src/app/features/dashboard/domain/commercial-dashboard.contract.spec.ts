import { describe, expect, it } from 'vitest';
import {
  commercialPlot,
  formatRate,
  goalAmount,
  goalProgress,
  parseCommercialSnapshot,
} from './commercial-dashboard.contract';

const id = (n: number) => `c31ac59c-8148-4664-8745-49600000000${n}`;
const figures = {
  revenue: '1000.00',
  sales: 2,
  salesAmount: '2000.00',
  collected: '1400.00',
  outstanding: '600.00',
  overdue: '0.00',
  proformas: 4,
  converted: 2,
  conversionRate: 50,
  targets: { revenue: '5000.00', sales: 4, collected: '0.00' },
};
const snapshot = {
  ...figures,
  month: '2027-01',
  commercialId: null,
  currency: 'XOF',
  monthly: [
    { month: '2026-12', revenue: '-200.00', collected: '0.00', sales: 0 },
    { month: '2027-01', revenue: '1000.00', collected: '1400.00', sales: 2 },
  ],
  receivablesTotal: 1,
  receivables: [
    {
      orderId: id(1),
      number: 'CMD-1',
      customerId: id(2),
      customer: 'Ferme Diallo',
      phone: null,
      dueAt: null,
      overdue: false,
      outstanding: '600.00',
    },
  ],
  reminders: [
    {
      id: id(3),
      customerId: id(2),
      customer: 'Ferme Diallo',
      phone: '+221770000000',
      orderId: null,
      order: null,
      dueAt: '2027-01-15T08:00:00.000Z',
      note: 'Rappeler',
    },
  ],
  team: [
    { ...figures, commercialId: id(4), name: 'Awa', active: true },
    { ...figures, commercialId: null, name: null, active: true },
  ],
};

describe('Tableau de bord commercial', () => {
  it('lit les indicateurs et refuse des données incomplètes', () => {
    const parsed = parseCommercialSnapshot(snapshot);
    expect(parsed.team.map((row) => row.name)).toEqual(['Awa', null]);
    expect(parsed.receivables[0]).toMatchObject({ dueAt: null, outstanding: '600.00' });
    expect(() => parseCommercialSnapshot({ ...snapshot, revenue: 1000 })).toThrow('invalides');
    expect(() => parseCommercialSnapshot({ ...snapshot, team: undefined })).toThrow('invalides');
    expect(() => parseCommercialSnapshot({ ...snapshot, conversionRate: 120 })).toThrow('invalides');
  });

  it('mesure l’avancement, sans pourcentage quand aucun objectif n’est fixé', () => {
    expect(goalProgress('1000.00', '5000.00')).toBe(20);
    expect(goalProgress(6, 4)).toBe(150);
    expect(goalProgress('-50.00', '100.00')).toBe(0);
    expect(goalProgress('1000.00', '0.00')).toBeNull();
    expect(formatRate(71.4)).toBe('71,4 %');
  });

  it('comprend les montants saisis à la main', () => {
    expect(goalAmount('5 000 000')).toBe('5000000');
    expect(goalAmount('1500,50')).toBe('1500.50');
    expect(goalAmount('')).toBe('0');
    expect(() => goalAmount('-10')).toThrow('montant positif');
    expect(() => goalAmount('beaucoup')).toThrow('montant positif');
  });

  it('trace les ventes et garde un mois négatif sous le zéro', () => {
    const months = parseCommercialSnapshot(snapshot).monthly;
    expect(commercialPlot(months, 'revenue').bars.map((bar) => bar.negative)).toEqual([true, false]);
    const sales = commercialPlot(months, 'sales');
    expect(sales.bars.map((bar) => [bar.amount, bar.height])).toEqual([
      ['0 vente', 0],
      ['2 ventes', 50],
    ]);
    expect(sales.axis).toEqual(['4', '3', '2', '1', '0']);
    expect(commercialPlot([], 'sales').bars).toEqual([]);
  });
});
