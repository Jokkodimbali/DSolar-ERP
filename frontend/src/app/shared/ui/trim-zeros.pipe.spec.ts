import { describe, expect, it } from 'vitest';
import { trimZeros } from './trim-zeros.pipe';

describe('trimZeros', () => {
  it('retire les zéros décimaux inutiles sans changer la valeur', () => {
    expect(trimZeros('1.000')).toBe('1');
    expect(trimZeros('10')).toBe('10');
    expect(trimZeros('1.500')).toBe('1.5');
    expect(trimZeros('18.0000')).toBe('18');
    expect(trimZeros('0.0000')).toBe('0');
  });
});
