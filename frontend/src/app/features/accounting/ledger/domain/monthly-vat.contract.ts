import { isRecord } from '../../../../core/api/api-contract';
import { paymentMethods } from '../../../sales/domain/payment.contract';
import { cashAmount, cents } from '../../../treasury/domain/treasury.contract';

/** La TVA ne se verse pas en espèces. */
export const vatPaymentMethods = {
  BANK_TRANSFER: paymentMethods.BANK_TRANSFER,
  CHEQUE: paymentMethods.CHEQUE,
  MOBILE_MONEY: paymentMethods.MOBILE_MONEY,
  OTHER: paymentMethods.OTHER,
} as const;
export type VatPaymentMethod = keyof typeof vatPaymentMethods;

export interface VatPaymentInput {
  amount: string;
  method: VatPaymentMethod;
  reference: string;
  operationKey: string;
}

function invalid(): never {
  throw new Error('Données de TVA incohérentes.');
}
const record = (value: unknown) => (isRecord(value) ? value : invalid());
const array = (value: unknown): unknown[] => (Array.isArray(value) ? value : invalid());
const text = (value: unknown): string => (typeof value === 'string' && value.trim() ? value : invalid());
const optionalText = (value: unknown) => (value === null ? null : text(value));
const amount = (value: unknown) => cashAmount(value, true, true);
const optionalAmount = (value: unknown) => (value === null ? null : amount(value));
const flag = (value: unknown): boolean => (typeof value === 'boolean' ? value : invalid());
const timestamp = (value: unknown) => {
  const raw = text(value);
  return Number.isFinite(Date.parse(raw)) ? raw : invalid();
};

/** Total d'une colonne, au centime près. */
export function sumAmounts(values: (string | null)[]): string {
  const total = values.reduce((sum, value) => sum + cents(value ?? '0'), 0n);
  const absolute = total < 0n ? -total : total;
  return `${total < 0n ? '-' : ''}${absolute / 100n}.${String(absolute % 100n).padStart(2, '0')}`;
}

function piece(value: unknown) {
  const row = record(value);
  return {
    row,
    id: text(row['id']),
    reference: text(row['reference']),
    issuedAt: timestamp(row['issuedAt']),
  };
}

function sale(value: unknown) {
  const { row, ...head } = piece(value);
  return {
    ...head,
    customer: text(row['customer']),
    customerTaxId: optionalText(row['customerTaxId']),
    ht: amount(row['ht']),
    vat: amount(row['vat']),
    ttc: amount(row['ttc']),
  };
}

function creditNote(value: unknown) {
  const { row, ...head } = piece(value);
  return { ...head, invoice: text(row['invoice']), vat: optionalAmount(row['vat']) };
}

function purchase(value: unknown) {
  const { row, ...head } = piece(value);
  return {
    ...head,
    supplier: text(row['supplier']),
    supplierTaxId: optionalText(row['supplierTaxId']),
    ht: optionalAmount(row['ht']),
    vat: optionalAmount(row['vat']),
    ttc: optionalAmount(row['ttc']),
    deductible: flag(row['deductible']),
  };
}

function expense(value: unknown) {
  const { row, ...head } = piece(value);
  return {
    ...head,
    description: text(row['description']),
    vat: amount(row['vat']),
    ttc: amount(row['ttc']),
  };
}

function supplierCredit(value: unknown) {
  const { row, ...head } = piece(value);
  return { ...head, ht: amount(row['ht']), vat: amount(row['vat']) };
}

function payment(value: unknown) {
  const row = record(value);
  const method = text(row['method']);
  return {
    id: text(row['id']),
    amount: amount(row['amount']),
    method: method in paymentMethods ? paymentMethods[method as keyof typeof paymentMethods] : invalid(),
    reference: text(row['reference']),
    paidAt: timestamp(row['paidAt']),
  };
}

const totalKeys = [
  'collected',
  'credited',
  'deductible',
  'deductibleInvoices',
  'deductibleExpenses',
  'supplierCredits',
  'previousCredit',
  'payable',
  'credit',
  'net',
] as const;

function parseTotals(value: unknown) {
  const raw = record(value);
  const totals = Object.fromEntries(totalKeys.map((key) => [key, amount(raw[key])])) as Record<
    (typeof totalKeys)[number],
    string
  >;
  const of = (key: (typeof totalKeys)[number]) => cents(totals[key]);
  const balance = of('net') - of('previousCredit');
  if (
    of('deductible') !== of('deductibleInvoices') + of('deductibleExpenses') - of('supplierCredits') ||
    of('net') !== of('collected') - of('credited') - of('deductible') ||
    of('payable') !== (balance > 0n ? balance : 0n) ||
    of('credit') !== (balance < 0n ? -balance : 0n)
  )
    return invalid();
  return totals;
}

export function parseVatStatement(value: unknown, month: string) {
  const data = record(value);
  if (data['month'] !== month) return invalid();
  const due = record(data['due']);
  const rates = record(data['rates']);
  return {
    month,
    complete: flag(data['complete']),
    warnings: array(data['warnings']).map(text),
    totals: parseTotals(data['totals']),
    due: { outstanding: amount(due['outstanding']), payments: array(due['payments']).map(payment) },
    rates: {
      exemptHt: amount(rates['exemptHt']),
      standardHt: amount(rates['standardHt']),
      standardVat: amount(rates['standardVat']),
    },
    sales: array(data['sales']).map(sale),
    creditNotes: array(data['creditNotes']).map(creditNote),
    purchases: array(data['purchases']).map(purchase),
    expenses: array(data['expenses']).map(expense),
    supplierCredits: array(data['supplierCredits']).map(supplierCredit),
  };
}

export type VatStatement = ReturnType<typeof parseVatStatement>;
