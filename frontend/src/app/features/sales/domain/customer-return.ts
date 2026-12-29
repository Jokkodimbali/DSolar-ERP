import { isRecord } from '../../../core/api/api-contract';
import { storeId } from '../../stores/domain/store.contract';
import type { PaymentMethod } from './payment.contract';

function invalid(): never {
  throw new Error('Données de retour incohérentes.');
}
const record = (value: unknown) => (isRecord(value) ? value : invalid());
const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value : invalid());
const whole = (value: unknown) => (/^\d{1,15}$/.test(text(value)) ? Number(value) : invalid());
const money = (value: unknown) => (/^\d{1,16}\.\d{2}$/.test(text(value)) ? (value as string) : invalid());

export function parseReturnOptions(value: unknown) {
  if (!Array.isArray(value)) return invalid();
  return value.map((raw: unknown) => {
    const row = record(raw);
    return {
      invoiceLineId: storeId(row['invoiceLineId']),
      productName: text(row['productName']),
      quantity: whole(row['quantity']),
      delivered: whole(row['delivered']),
      returned: whole(row['returned']),
      returnable: whole(row['returnable']),
    };
  });
}
export type ReturnableLine = ReturnType<typeof parseReturnOptions>[number];

export function parseReturnResult(value: unknown) {
  const row = record(value);
  return {
    creditNoteId: storeId(row['creditNoteId']),
    number: text(row['number']),
    amount: money(row['amount']),
    refunded: money(row['refunded']),
  };
}

export function customerReturnCommand(
  lines: readonly ReturnableLine[],
  quantities: Record<string, string>,
  reason: string,
  restock: boolean,
  refundMethod: PaymentMethod,
  operationKey: string,
) {
  const motive = reason.trim();
  const returned = lines.flatMap((line) => {
    const quantity = (quantities[line.invoiceLineId] ?? '').trim();
    if (quantity === '' || quantity === '0') return [];
    if (!/^[1-9]\d{0,14}$/.test(quantity) || Number(quantity) > line.returnable)
      throw new Error(`${line.productName} : saisissez un nombre entier, ${line.returnable} au maximum.`);
    return [{ invoiceLineId: line.invoiceLineId, quantity }];
  });
  if (!returned.length) throw new Error('Saisissez au moins une quantité rendue.');
  if (motive.length < 10) throw new Error('Indiquez le motif du retour (10 caractères minimum).');
  return { operationKey, reason: motive, lines: returned, restock, refundMethod };
}
export type CustomerReturnCommand = ReturnType<typeof customerReturnCommand>;
