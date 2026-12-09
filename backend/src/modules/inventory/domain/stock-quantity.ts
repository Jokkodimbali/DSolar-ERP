// Business rule: every quantity handled by the ERP (sales, purchases, transfers,
// counts, returns, adjustments) is a whole number of units. PostgreSQL keeps
// Decimal(18,3) columns; every entered quantity is guarded by a CHECK constraint.
export const MAX_QUANTITY_DIGITS = 15;
export const WHOLE_QUANTITY_PATTERN = /^(?:0|[1-9]\d{0,14})$/;
export const MAX_WHOLE_QUANTITY = 10 ** MAX_QUANTITY_DIGITS - 1;
export const POSITIVE_WHOLE_QUANTITY_PATTERN = /^[1-9]\d{0,14}$/;
export const WHOLE_QUANTITY_MESSAGE = 'Les quantités doivent être des nombres entiers, sans décimales.';

/** Whole quantity sent as text; zero is accepted only when allowZero is true. */
export function validWholeQuantity(value: unknown, allowZero = false): value is string {
  return (
    typeof value === 'string' &&
    (allowZero ? WHOLE_QUANTITY_PATTERN : POSITIVE_WHOLE_QUANTITY_PATTERN).test(value)
  );
}

/** Whole, strictly positive quantity sent as a JSON number. */
export function validWholeQuantityNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value <= MAX_WHOLE_QUANTITY;
}

export function validWholeStockQuantity(value: string): boolean {
  return validWholeQuantity(value);
}
