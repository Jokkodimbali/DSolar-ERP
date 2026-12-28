import { describe, expect, it } from 'vitest';
import { unitLabel } from './unit-label.pipe';

describe('unitLabel', () => {
  it('écrit l’unité en français et l’accorde avec la quantité', () => {
    expect(unitLabel('PIECE')).toBe('pièce');
    expect(unitLabel('PIECE', '1.500')).toBe('pièce');
    expect(unitLabel('PIECE', '4.000')).toBe('pièces');
    expect(unitLabel('METRE', '0.000')).toBe('mètre');
    expect(unitLabel('ROULEAU', 3)).toBe('rouleaux');
    expect(unitLabel('KG', 12)).toBe('kg');
  });

  it('garde une unité saisie librement, sans majuscules', () => {
    expect(unitLabel('SACHET', 3)).toBe('sachet');
  });
});
