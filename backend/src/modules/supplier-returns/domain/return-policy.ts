import { validWholeQuantity } from '../../inventory/domain/stock-quantity';

export function validReturnQuantity(value: string): boolean {
  return validWholeQuantity(value);
}
