import { aggregateCents, moneyText } from './ledger-policy';
import {
  ASSET_LINES,
  BALANCE_RULES,
  CASH_FLOW_LINES,
  INCOME_LINES,
  INCOME_RULES,
  LIABILITY_LINES,
  type StatementLayout,
} from './syscohada-layout';

export interface SyscohadaBalance {
  code: string;
  openingDebit: string;
  openingCredit: string;
  periodDebit: string;
  periodCredit: string;
}

export interface StatementLine {
  ref: string;
  label: string;
  total: boolean;
  amount: string;
  previous: string | null;
}

interface Account {
  code: string;
  opening: bigint;
  debit: bigint;
  credit: bigint;
  movement: bigint;
  closing: bigint;
}

type Values = Map<string, bigint>;

/** Valeur de la règle au préfixe le plus long qui correspond au compte. */
function rule<T>(rules: Record<string, T>, code: string): T | undefined {
  for (let length = code.length; length > 0; length--) {
    const match = rules[code.slice(0, length)];
    if (match !== undefined) return match;
  }
  return undefined;
}

const isResult = (code: string) => /^[678]/.test(code);
const add = (values: Values, ref: string, amount: bigint) =>
  values.set(ref, (values.get(ref) ?? 0n) + amount);

/** Postes dans l'ordre officiel ; les totaux s'additionnent au fil de la lecture. */
function withTotals(layout: StatementLayout, values: Values) {
  for (const [ref, , parts] of layout)
    if (parts)
      values.set(
        ref,
        parts.reduce((sum, part) => sum + (values.get(part) ?? 0n), 0n),
      );
  return values;
}

function balanceSheetValues(accounts: Account[]) {
  const values: Values = new Map();
  for (const account of accounts) {
    if (isResult(account.code)) {
      add(values, 'CJ', -account.movement);
      add(values, 'CH', -account.opening);
      continue;
    }
    const [debitRef, creditRef] = rule(BALANCE_RULES, account.code) ?? ['BJ', 'DM'];
    const ref = account.closing >= 0n ? debitRef : creditRef;
    // Les postes de l'actif sont débiteurs, ceux du passif créditeurs.
    add(values, ref, ASSET_LINES.some(([line]) => line === ref) ? account.closing : -account.closing);
  }
  withTotals(ASSET_LINES, values);
  withTotals(LIABILITY_LINES, values);
  return values;
}

function incomeValues(accounts: Account[]) {
  const values: Values = new Map();
  for (const account of accounts.filter((row) => isResult(row.code)))
    // Produits positifs, charges négatives : chaque solde intermédiaire est une somme.
    add(values, rule(INCOME_RULES, account.code) ?? 'RJ', -account.movement);
  return withTotals(INCOME_LINES, values);
}

function cashFlowValues(accounts: Account[], result: bigint) {
  const pick = (include: RegExp, exclude?: RegExp) =>
    accounts.filter((row) => include.test(row.code) && !exclude?.test(row.code));
  const sum = (rows: Account[], field: 'opening' | 'debit' | 'credit' | 'movement' | 'closing') =>
    rows.reduce((total, row) => total + row[field], 0n);
  const variation = (include: RegExp, exclude?: RegExp) => -sum(pick(include, exclude), 'movement');

  const receivable = /^(409|41(?!9)|445|4449|491)/;
  const hao = /^(485|488)/;
  const investmentDebt = /^(481|482)/;
  const dividends = /^465/;
  // Dotations nettes des reprises : charges sans sortie d'argent.
  const nonCash = sum(pick(/^(68|69|79)/), 'movement');
  const disposals = sum(pick(/^(81|82)/), 'movement');
  const investing =
    variation(/^(2|481|482)/) -
    sum(pick(/^81/), 'movement') -
    sum(pick(/^82/), 'movement') -
    nonCash +
    variation(/^(15|19)/);

  const values: Values = new Map([
    ['ZA', sum(pick(/^5/), 'opening')],
    ['FA', result + nonCash + disposals],
    ['FB', -sum(pick(hao), 'movement')],
    ['FC', variation(/^3/)],
    ['FD', -sum(pick(receivable), 'movement')],
    [
      'FE',
      variation(
        /^[49]/,
        new RegExp(`${receivable.source}|${hao.source}|${investmentDebt.source}|${dividends.source}`),
      ),
    ],
    ['FF', -sum(pick(/^21/), 'debit')],
    ['FH', -sum(pick(/^2[67]/), 'debit')],
    ['FI', -sum(pick(/^82/), 'movement')],
    ['FJ', sum(pick(/^2[67]/), 'credit')],
    ['FK', variation(/^10/)],
    ['FL', variation(/^14/)],
    ['FN', variation(/^(11|12|13|465)/)],
    ['FO', sum(pick(/^(16|18)/), 'credit')],
    ['FP', sum(pick(/^17/), 'credit')],
    ['FQ', -sum(pick(/^1[678]/), 'debit')],
  ]);
  values.set('FG', investing - ['FF', 'FH', 'FI', 'FJ'].reduce((total, ref) => total + values.get(ref)!, 0n));
  return withTotals(CASH_FLOW_LINES, values);
}

function compute(rows: SyscohadaBalance[]) {
  const accounts: Account[] = rows.map((row) => {
    const opening = aggregateCents(row.openingDebit) - aggregateCents(row.openingCredit);
    const debit = aggregateCents(row.periodDebit);
    const credit = aggregateCents(row.periodCredit);
    const movement = debit - credit;
    return { code: row.code, opening, debit, credit, movement, closing: opening + movement };
  });
  const income = incomeValues(accounts);
  const balance = balanceSheetValues(accounts);
  const cash = cashFlowValues(accounts, income.get('XI') ?? 0n);
  const treasury = accounts
    .filter((row) => row.code.startsWith('5'))
    .reduce((total, row) => total + row.closing, 0n);
  return {
    income,
    balance,
    cash,
    balanced: (balance.get('BZ') ?? 0n) === (balance.get('DZ') ?? 0n),
    cashReconciled: (cash.get('ZH') ?? 0n) === treasury,
  };
}

function lines(layout: StatementLayout, current: Values, previous: Values | undefined): StatementLine[] {
  return layout.map(([ref, label, parts]) => ({
    ref,
    label,
    total: !!parts,
    amount: moneyText(current.get(ref) ?? 0n),
    previous: previous ? moneyText(previous.get(ref) ?? 0n) : null,
  }));
}

/** Totaux du bilan officiel, pour que tout résumé donne les mêmes chiffres. */
export function syscohadaTotals(sheet: { assets: StatementLine[]; liabilities: StatementLine[] }) {
  const of = (lines: StatementLine[], ref: string) =>
    aggregateCents(lines.find((line) => line.ref === ref)?.amount ?? '0');
  const assets = of(sheet.assets, 'BZ');
  const total = of(sheet.liabilities, 'DZ');
  const equity = of(sheet.liabilities, 'CP');
  return {
    assets: moneyText(assets),
    liabilities: moneyText(total - equity),
    totalEquity: moneyText(equity),
    totalLiabilitiesAndEquity: moneyText(total),
    difference: moneyText(assets - total),
    balanced: assets === total,
  };
}

/** Bilan, compte de résultat et flux de trésorerie du système normal SYSCOHADA. */
export function buildSyscohadaStatements(accounts: SyscohadaBalance[], previous?: SyscohadaBalance[]) {
  const current = compute(accounts);
  const before = previous ? compute(previous) : undefined;
  return {
    balanceSheet: {
      assets: lines(ASSET_LINES, current.balance, before?.balance),
      liabilities: lines(LIABILITY_LINES, current.balance, before?.balance),
      balanced: current.balanced,
    },
    incomeStatement: lines(INCOME_LINES, current.income, before?.income),
    cashFlow: lines(CASH_FLOW_LINES, current.cash, before?.cash),
    cashReconciled: current.cashReconciled,
  };
}

export type SyscohadaStatements = ReturnType<typeof buildSyscohadaStatements>;
