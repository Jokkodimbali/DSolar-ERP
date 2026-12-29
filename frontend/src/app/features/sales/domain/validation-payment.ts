import { paymentMethods, type PaymentMethod } from './payment.contract';

export type ValidationPayment =
  | { mode: 'FULL'; method: PaymentMethod }
  | { mode: 'PARTIAL'; method: PaymentMethod; amount: string; balanceDueAt?: string };

const cents = (value: string) => {
  const [whole = '0', fraction = ''] = value.split('.');
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
};

/** Encaissement demandé à la validation d’un devis. */
export function validationPayment(
  mode: 'FULL' | 'PARTIAL',
  total: string,
  amount: string,
  method: string,
  balanceDueAt = '',
): ValidationPayment {
  if (!(method in paymentMethods)) throw new Error('Mode de règlement invalide.');
  if (mode === 'FULL') return { mode, method: method as PaymentMethod };
  const value = amount.replace(/\s/g, '').replace(',', '.');
  if (
    !/^(?:0|[1-9]\d{0,15})(?:\.\d{1,2})?$/.test(value) ||
    cents(value) <= 0n ||
    cents(value) >= cents(total)
  )
    throw new Error('La première tranche doit être un montant inférieur au total.');
  return {
    mode,
    method: method as PaymentMethod,
    amount: value,
    ...(balanceDueAt ? { balanceDueAt } : {}),
  };
}
