import { describe, expect, it } from 'vitest';
import {
  matchesReturnAction,
  parseSupplierReturn,
  parseSupplierReturnPage,
  returnAction,
} from './supplier-return.contract';

const id = 'c31ac59c-8148-4664-8745-496a9618f202';
const row = {
  id,
  receiptId: id,
  receipt: { id, number: 'BR-CI', storeId: id },
  status: 'DRAFT',
  reason: 'Produit endommagé',
  total: '100.25',
  createdAt: '2026-11-26T00:00:00Z',
  credit: null,
  lines: [
    {
      id,
      returnId: id,
      receiptLineId: id,
      quantity: '1',
      unitCost: '100.25',
      total: '100.25',
      serials: [],
    },
  ],
};
describe('Contrats des retours fournisseurs', () => {
  it('conserve les décimales et valide la pagination', () => {
    expect(parseSupplierReturn(row).total).toBe('100.25');
    expect(
      parseSupplierReturnPage({ items: [row], pagination: { page: 1, limit: 10, total: 1, pages: 1 } }).total,
    ).toBe(1);
  });
  it('accepte une ligne de liste compacte sans détails de séries', () => {
    const compact = {
      ...row,
      lines: row.lines.map(({ id, returnId, receiptLineId, quantity, unitCost, total }) => ({
        id,
        returnId,
        receiptLineId,
        quantity,
        unitCost,
        total,
      })),
    };
    const parsed = parseSupplierReturnPage({
      items: [compact],
      pagination: { page: 1, limit: 10, total: 1, pages: 1 },
    });
    expect(parsed.items[0]?.lines[0]?.serials).toEqual([]);
  });
  it('refuse les valorisations et références incohérentes', () => {
    expect(() => parseSupplierReturn({ ...row, total: '100.26' })).toThrow();
    expect(() =>
      parseSupplierReturn({ ...row, credit: { returnId: id, amount: '100.25', reference: 'AV-CI' } }),
    ).toThrow();
    expect(() => parseSupplierReturn({ ...row, lines: [] })).toThrow();
  });
  it('contrôle les transitions et impose les références et motifs', () => {
    const draft = parseSupplierReturn(row);
    expect(returnAction(draft, 'confirm')).toEqual({ kind: 'confirm' });
    expect(returnAction(draft, 'cancel', ' Erreur de saisie ')).toEqual({
      kind: 'cancel',
      reason: 'Erreur de saisie',
    });
    expect(() => returnAction(draft, 'cancel', ' ')).toThrow();
    expect(() => returnAction(draft, 'credit', 'AV-CI')).toThrow();
    const confirmed = parseSupplierReturn({ ...row, status: 'CONFIRMED' });
    expect(matchesReturnAction(confirmed, { kind: 'confirm' })).toBe(true);
    expect(returnAction(confirmed, 'credit', ' AV-CI ')).toEqual({
      kind: 'credit',
      reference: 'AV-CI',
      taxAmount: '0',
    });
    expect(returnAction(confirmed, 'credit', 'AV-CI', '15,25')).toMatchObject({ taxAmount: '15.25' });
    expect(() => returnAction(confirmed, 'credit', 'AV-CI', confirmed.total + '0')).toThrow();
    expect(() => returnAction(confirmed, 'credit', 'AV-CI', '-1')).toThrow();
    expect(() => returnAction(confirmed, 'cancel', 'Motif')).toThrow();
    expect(matchesReturnAction(confirmed, { kind: 'credit', reference: 'AV-CI', taxAmount: '0' })).toBe(
      false,
    );
  });
});
