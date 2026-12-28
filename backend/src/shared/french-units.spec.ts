import { frenchQuantity, plural, unitLabel } from './french-units';

describe('libellés français des unités', () => {
  it('traduit et accorde les unités', () => {
    expect(unitLabel('PIECE', '4.000')).toBe('pièces');
    expect(unitLabel('METRE', '1')).toBe('mètre');
    expect(unitLabel('SACHET', 3)).toBe('sachet');
  });

  it('accorde à partir de deux et écrit la quantité lisiblement', () => {
    expect(plural(0, 'disponible')).toBe('disponible');
    expect(plural(2, 'disponible')).toBe('disponibles');
    expect(frenchQuantity('4.000')).toBe('4');
    expect(frenchQuantity('1.500')).toBe('1,5');
    expect(frenchQuantity('10')).toBe('10');
  });
});
