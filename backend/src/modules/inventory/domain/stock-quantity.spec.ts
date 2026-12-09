import { MAX_WHOLE_QUANTITY, validWholeQuantity, validWholeQuantityNumber } from './stock-quantity';

describe('Quantités entières', () => {
  it.each(['1', '42', '999999999999999'])('accepte %s', (value) => {
    expect(validWholeQuantity(value)).toBe(true);
  });
  it.each(['0', '-1', '0.5', '2.000', '1,5', '1e3', 'NaN', 'Infinity', '', '01', '1000000000000000'])(
    'refuse %s',
    (value) => expect(validWholeQuantity(value)).toBe(false),
  );
  it('accepte zéro seulement quand il est autorisé', () => {
    expect(validWholeQuantity('0', true)).toBe(true);
    expect(validWholeQuantity('0.5', true)).toBe(false);
  });
  it('contrôle les quantités numériques', () => {
    expect(validWholeQuantityNumber(3)).toBe(true);
    expect(validWholeQuantityNumber(MAX_WHOLE_QUANTITY)).toBe(true);
    for (const value of [0, -1, 2.5, 0.001, NaN, Infinity, MAX_WHOLE_QUANTITY + 1, '3'])
      expect(validWholeQuantityNumber(value)).toBe(false);
  });
});
