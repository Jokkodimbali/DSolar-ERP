import { buildSyscohadaStatements, syscohadaTotals, SyscohadaBalance } from './syscohada-statements';

const account = (
  code: string,
  movement: { debit?: number; credit?: number } = {},
  opening: { debit?: number; credit?: number } = {},
): SyscohadaBalance => ({
  code,
  openingDebit: String(opening.debit ?? 0),
  openingCredit: String(opening.credit ?? 0),
  periodDebit: String(movement.debit ?? 0),
  periodCredit: String(movement.credit ?? 0),
});

// Capital 1 000 000, achat 600 000 HT + 108 000 TVA, vente 500 000 HT + 90 000 TVA
// encaissée en partie, stock final 200 000, fournisseur réglé 400 000, carburant 50 000.
const accounts = [
  account('101000', { credit: 1_000_000 }),
  account('521000', { debit: 1_000_000, credit: 400_000 }),
  account('601000', { debit: 600_000 }),
  account('445200', { debit: 108_000 }),
  account('401000', { debit: 400_000, credit: 708_000 }),
  account('408100'),
  account('701000', { credit: 500_000 }),
  account('443100', { credit: 90_000 }),
  account('411000', { debit: 590_000, credit: 300_000 }),
  account('571000', { debit: 300_000, credit: 50_000 }),
  account('605300', { debit: 50_000 }),
  account('311000', { debit: 200_000 }),
  account('603100', { credit: 200_000 }),
];

const value = (lines: { ref: string; amount: string }[], ref: string) =>
  lines.find((line) => line.ref === ref)?.amount;

describe('buildSyscohadaStatements', () => {
  const report = buildSyscohadaStatements(accounts);

  it('presents the income statement with the SYSCOHADA intermediate balances', () => {
    const lines = report.incomeStatement;
    expect(
      ['TA', 'RA', 'RB', 'XA', 'XB', 'RE', 'XC', 'XD', 'XE', 'XI'].map((ref) => value(lines, ref)),
    ).toEqual([
      '500000.00',
      '-600000.00',
      '200000.00',
      '100000.00',
      '500000.00',
      '-50000.00',
      '50000.00',
      '50000.00',
      '50000.00',
      '50000.00',
    ]);
  });

  it('balances the balance sheet, each third-party account on the side of its balance', () => {
    const { assets, liabilities } = report.balanceSheet;
    expect(['BB', 'BI', 'BJ', 'BS', 'BZ'].map((ref) => value(assets, ref))).toEqual([
      '200000.00',
      '290000.00',
      '108000.00',
      '850000.00',
      '1448000.00',
    ]);
    expect(['CA', 'CJ', 'DJ', 'DK', 'DZ'].map((ref) => value(liabilities, ref))).toEqual([
      '1000000.00',
      '50000.00',
      '308000.00',
      '90000.00',
      '1448000.00',
    ]);
    expect(report.balanceSheet.balanced).toBe(true);
  });

  it('explains the whole cash variation', () => {
    const lines = report.cashFlow;
    expect(['ZA', 'FA', 'FC', 'FD', 'FE', 'ZB', 'FK', 'ZG', 'ZH'].map((ref) => value(lines, ref))).toEqual([
      '0.00',
      '50000.00',
      '-200000.00',
      '-398000.00',
      '398000.00',
      '-150000.00',
      '1000000.00',
      '850000.00',
      '850000.00',
    ]);
    expect(report.cashReconciled).toBe(true);
  });

  it('keeps earlier results in retained earnings and shows the previous year beside', () => {
    const withHistory = buildSyscohadaStatements(
      [
        account('521000', { debit: 100 }, { debit: 400 }),
        account('701000', { credit: 100 }, { credit: 400 }),
      ],
      [account('521000', { debit: 400 }), account('701000', { credit: 400 })],
    );
    const passif = withHistory.balanceSheet.liabilities;

    expect([value(passif, 'CH'), value(passif, 'CJ')]).toEqual(['400.00', '100.00']);
    expect(passif.find((line) => line.ref === 'CJ')?.previous).toBe('400.00');
    expect(withHistory.incomeStatement.find((line) => line.ref === 'XI')?.previous).toBe('400.00');
    expect(withHistory.cashFlow.find((line) => line.ref === 'ZH')?.previous).toBe('400.00');
  });

  it('never drops an account: unusual codes still reach a line', () => {
    const odd = buildSyscohadaStatements([
      account('999999', { debit: 10 }),
      account('699000', { debit: 5 }),
      account('101000', { credit: 15 }),
    ]);
    expect(odd.balanceSheet.balanced).toBe(true);
    expect(value(odd.incomeStatement, 'XI')).toBe('-5.00');
  });
});

describe('syscohadaTotals', () => {
  it('ne compense pas un découvert ni une avance fournisseur dans le résumé du bilan', () => {
    const report = buildSyscohadaStatements([
      account('101000', { credit: 100 }),
      account('571000', { debit: 100 }),
      account('521000', { credit: 40 }),
      account('408100', { debit: 40 }),
    ]);
    expect(syscohadaTotals(report.balanceSheet)).toEqual({
      assets: '140.00',
      liabilities: '40.00',
      totalEquity: '100.00',
      totalLiabilitiesAndEquity: '140.00',
      difference: '0.00',
      balanced: true,
    });
  });
});
