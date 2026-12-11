import { isRecord } from '../../../../core/api/api-contract';
import { cashAmount, cents } from '../../../treasury/domain/treasury.contract';

function invalid(): never {
  throw new Error('États SYSCOHADA incohérents.');
}
const record = (value: unknown) => (isRecord(value) ? value : invalid());
const text = (value: unknown): string => (typeof value === 'string' && value.trim() ? value : invalid());
const flag = (value: unknown): boolean => (typeof value === 'boolean' ? value : invalid());
const amount = (value: unknown) => cashAmount(value, true, true);

function lines(value: unknown) {
  if (!Array.isArray(value)) return invalid();
  const result = value.map((raw: unknown) => {
    const row = record(raw);
    return {
      ref: text(row['ref']),
      label: text(row['label']),
      total: flag(row['total']),
      amount: amount(row['amount']),
      previous: row['previous'] === null ? null : amount(row['previous']),
    };
  });
  return new Set(result.map((line) => line.ref)).size === result.length ? result : invalid();
}

export function parseSyscohada(value: unknown) {
  if (value === undefined) return null;
  const data = record(value);
  const sheet = record(data['balanceSheet']);
  const assets = lines(sheet['assets']);
  const liabilities = lines(sheet['liabilities']);
  const balanced = flag(sheet['balanced']);
  const total = (rows: typeof assets, ref: string) =>
    cents(rows.find((line) => line.ref === ref)?.amount ?? invalid());
  if (balanced !== (total(assets, 'BZ') === total(liabilities, 'DZ'))) return invalid();
  return {
    balanceSheet: { assets, liabilities, balanced },
    incomeStatement: lines(data['incomeStatement']),
    cashFlow: lines(data['cashFlow']),
    cashReconciled: flag(data['cashReconciled']),
  };
}

export type SyscohadaStatements = NonNullable<ReturnType<typeof parseSyscohada>>;
export type SyscohadaLine = SyscohadaStatements['cashFlow'][number];
