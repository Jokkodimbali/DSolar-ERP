import { describe, expect, it } from 'vitest';
import { shortRef } from './short-ref.pipe';

describe('shortRef', () => {
  it('raccourcit un identifiant technique comme sur les PDF', () => {
    expect(shortRef('BL-34D67225-A815-4AD8-99D8-6B2CDAAE905D')).toBe('BL-34D67225');
    expect(shortRef('BL-1E2CE17B-FCE')).toBe('BL-1E2CE17B-FCE');
    expect(shortRef('FAC-2026-00001')).toBe('FAC-2026-00001');
  });
});
