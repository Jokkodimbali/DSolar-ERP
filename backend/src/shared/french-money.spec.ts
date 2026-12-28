import { Prisma } from '@prisma/client';
import { francs } from './french-money';

describe('montants affichés dans les messages', () => {
  it('groupe les milliers et masque les centimes nuls', () => {
    expect(francs(new Prisma.Decimal('719800'))).toBe('719 800 FCFA');
    expect(francs('1250000.00')).toBe('1 250 000 FCFA');
    expect(francs('0.00')).toBe('0 FCFA');
  });

  it('garde les centimes utiles et le signe', () => {
    expect(francs('1234.50')).toBe('1 234,50 FCFA');
    expect(francs(new Prisma.Decimal('-90.25'))).toBe('-90,25 FCFA');
  });
});
