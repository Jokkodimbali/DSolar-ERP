import { BadRequestException } from '@nestjs/common';
import { ExpensesPort } from './expenses.port';
import { ExpensesService } from './expenses.service';

const input = {
  storeId: 'magasin',
  categoryId: 'categorie',
  description: 'Carburant',
  amount: '11800',
  operationKey: 'cle',
};

describe('ExpensesService VAT', () => {
  const create = jest.fn();
  const service = new ExpensesService({ create } as unknown as ExpensesPort);
  beforeEach(() => create.mockReset());

  it('keeps the deductible VAT of an expense, zero when there is none', () => {
    void service.create({ ...input, taxAmount: '1800' }, 'admin');
    void service.create(input, 'admin');

    expect(create.mock.calls.map(([expense]) => expense.taxAmount)).toEqual(['1800', '0']);
  });

  it.each(['11800', '12000', '-1', '1,5'])('refuses a VAT of %s on an expense of 11800', (taxAmount) => {
    expect(() => service.create({ ...input, taxAmount }, 'admin')).toThrow(BadRequestException);
    expect(create).not.toHaveBeenCalled();
  });
});
