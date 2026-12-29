import { describe, expect, it } from 'vitest';
import { customerReturnCommand, parseReturnOptions, parseReturnResult } from './customer-return';

const id = '3f2b1c80-8a2e-4d5a-9f3b-1a2b3c4d5e6f';
const option = {
  invoiceLineId: id,
  productName: 'Batterie',
  quantity: '3',
  delivered: '3',
  returned: '1',
  returnable: '2',
};

describe('retour client', () => {
  it('lit les lignes rendables et le résultat', () => {
    expect(parseReturnOptions([option])[0]?.returnable).toBe(2);
    expect(() => parseReturnOptions([{ ...option, returnable: '-1' }])).toThrow();
    expect(
      parseReturnResult({
        creditNoteId: id,
        number: 'AV-1',
        amount: '118.00',
        refunded: '0.00',
        refundMethod: null,
      }).refunded,
    ).toBe('0.00');
  });

  it('n’envoie que les quantités saisies, dans les limites rendables', () => {
    const lines = parseReturnOptions([option]);
    const command = (quantity: string, reason = 'Article défectueux rendu') =>
      customerReturnCommand(lines, { [id]: quantity }, reason, true, 'CASH', id);
    expect(command('2')).toEqual({
      operationKey: id,
      reason: 'Article défectueux rendu',
      lines: [{ invoiceLineId: id, quantity: '2' }],
      restock: true,
      refundMethod: 'CASH',
    });
    expect(() => command('3')).toThrow('Batterie');
    expect(() => command('1,5')).toThrow('Batterie');
    expect(() => command('')).toThrow('quantité');
    expect(() => command('1', 'court')).toThrow('motif');
  });
});
