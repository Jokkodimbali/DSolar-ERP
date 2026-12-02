import { describe, expect, it } from 'vitest';
import { parseBalance, parseStatements, parseWorkspace } from './ledger.contract';

const id = 'c31ac59c-8148-4664-8745-496a9618f202';
const other = 'c31ac59c-8148-4664-8745-496a9618f203';
const debit = '999999999999999999.01';
const balance = {
  rows: [
    { id, code: '411', name: 'Clients', debit, credit: '0', balance: debit },
    { id: other, code: '701', name: 'Ventes', debit: '0', credit: debit, balance: '-' + debit },
  ],
  debit,
  credit: debit,
  balanced: true,
};

describe('Consultation comptable', () => {
  it('préserve les montants exacts et vérifie les totaux', () => {
    expect(parseBalance(balance).debit).toBe(debit);
    expect(() => parseBalance({ ...balance, credit: '999999999999999999.00' })).toThrow();
    expect(() => parseBalance({ ...balance, balanced: false })).toThrow();
  });

  it('refuse les doublons de comptes', () => {
    expect(() => parseBalance({ ...balance, rows: [balance.rows[0], balance.rows[0]] })).toThrow();
  });

  it('refuse un état incomplet présenté comme définitif ou associé à une autre période', () => {
    const state = {
      periodId: id,
      provisional: true,
      closed: false,
      pendingSources: '1',
      unpostedEntries: 0,
      priorOpenPeriods: 0,
      coverage: {
        checked: true,
        unvaluedStockItems: '0',
        cashVarianceSessions: '0',
        unreconciledSuspenseBalance: '0.00',
      },
      complete: false,
      unclassified: [{ accountId: id, code: '701', name: 'Ventes' }],
    };
    expect(parseStatements(state, id).complete).toBe(false);
    expect(() => parseStatements({ ...state, provisional: false }, id)).toThrow();
    expect(() => parseStatements(state, other)).toThrow();
  });

  it('refuse un état clôturé avec une valorisation de stock ou un écart de caisse non résolu', () => {
    const state = {
      periodId: id,
      startsAt: '2026-01-01',
      endsAt: '2026-12-31',
      provisional: false,
      closed: true,
      pendingSources: '0',
      unpostedEntries: 0,
      priorOpenPeriods: 0,
      coverage: {
        checked: true,
        unvaluedStockItems: '0',
        cashVarianceSessions: '0',
        unreconciledSuspenseBalance: '0.00',
      },
      complete: true,
      incomeStatement: { revenue: '0', expenses: '0', result: '0' },
      balanceSheet: {
        assets: '0',
        liabilities: '0',
        totalEquity: '0',
        totalLiabilitiesAndEquity: '0',
        difference: '0',
        balanced: true,
      },
    };
    expect(parseStatements(state, id).provisional).toBe(false);
    expect(parseStatements({ ...state, coverage: undefined }, id).provisional).toBe(true);
    const legacyCoverage = parseStatements(
      {
        ...state,
        coverage: { checked: true, unvaluedStockItems: '0', cashVarianceSessions: '0' },
      },
      id,
    );
    expect(legacyCoverage.provisional).toBe(true);
    expect(legacyCoverage.coverage.checked).toBe(false);
    expect(() =>
      parseStatements(
        {
          ...state,
          coverage: {
            checked: true,
            unvaluedStockItems: '1',
            cashVarianceSessions: '0',
            unreconciledSuspenseBalance: '0.00',
          },
        },
        id,
      ),
    ).toThrow();
    expect(() =>
      parseStatements(
        {
          ...state,
          coverage: {
            checked: true,
            unvaluedStockItems: '0',
            cashVarianceSessions: '1',
            unreconciledSuspenseBalance: '0.00',
          },
        },
        id,
      ),
    ).toThrow();
  });

  it('force un état provisoire si le compte d’attente n’est pas soldé', () => {
    const state = {
      periodId: id,
      startsAt: '2026-01-01',
      endsAt: '2026-12-31',
      provisional: false,
      closed: true,
      pendingSources: '0',
      unpostedEntries: 0,
      priorOpenPeriods: 0,
      coverage: {
        checked: true,
        unvaluedStockItems: '0',
        cashVarianceSessions: '0',
        unreconciledSuspenseBalance: '-260000.00',
      },
      complete: true,
      incomeStatement: { revenue: '0', expenses: '0', result: '0' },
      balanceSheet: {
        assets: '0',
        liabilities: '0',
        totalEquity: '0',
        totalLiabilitiesAndEquity: '0',
        difference: '0',
        balanced: true,
      },
    };

    expect(parseStatements(state, id).provisional).toBe(true);
    expect(
      parseStatements({ ...state, coverage: { ...state.coverage, unreconciledSuspenseBalance: '0.00' } }, id)
        .provisional,
    ).toBe(false);
  });

  it('valide en un seul contrat les données de l’espace de travail', () => {
    const workspace = parseWorkspace({
      accounts: [{ id, code: '411000', name: 'Clients' }],
      periods: [{ id, name: 'Exercice 2026', startsAt: '2026-01-01', endsAt: '2026-12-31', closedAt: null }],
      selectedPeriodId: id,
      stockOpening: {
        canImport: false,
        effectiveAt: null,
        imported: false,
        reference: null,
        importedAt: null,
      },
      overview: {
        balance: {
          rows: [{ id, code: '411000', name: 'Clients', debit: '0', credit: '0', balance: '0' }],
          debit: '0',
          credit: '0',
          balanced: true,
        },
        statements: {
          periodId: id,
          startsAt: '2026-01-01',
          endsAt: '2026-12-31',
          closed: false,
          pendingSources: '0',
          unpostedEntries: 0,
          priorOpenPeriods: 0,
          coverage: {
            checked: true,
            unvaluedStockItems: '0',
            cashVarianceSessions: '0',
            unreconciledSuspenseBalance: '0.00',
          },
          provisional: true,
          complete: true,
          incomeStatement: { revenue: '0', expenses: '0', result: '0' },
          balanceSheet: {
            assets: '0',
            liabilities: '0',
            totalEquity: '0',
            totalLiabilitiesAndEquity: '0',
            difference: '0',
            balanced: true,
          },
        },
        automation: { enabled: true, closed: false, failures: [] },
        pending: { periodId: id, closed: false, items: [], hasMore: false },
      },
    });

    expect(workspace.selectedPeriodId).toBe(id);
    expect(workspace.accounts).toHaveLength(1);
    expect(workspace.overview?.balance.balanced).toBe(true);
  });

  it('refuse un espace qui mélange les périodes sélectionnées', () => {
    expect(() =>
      parseWorkspace({
        accounts: [],
        periods: [],
        selectedPeriodId: other,
        overview: null,
        stockOpening: {
          canImport: false,
          effectiveAt: null,
          imported: false,
          reference: null,
          importedAt: null,
        },
      }),
    ).toThrow();
  });
});
