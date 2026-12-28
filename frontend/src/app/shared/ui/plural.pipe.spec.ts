import { describe, expect, it } from 'vitest';
import { plural } from './plural.pipe';

describe('plural', () => {
  it('accorde à partir de deux', () => {
    expect(plural(0, 'alerte')).toBe('alerte');
    expect(plural(1, 'alerte')).toBe('alerte');
    expect(plural(2, 'alerte')).toBe('alertes');
    expect(plural('3', 'facture trouvée', 'factures trouvées')).toBe('factures trouvées');
  });
});
