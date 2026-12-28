import { describe, expect, it } from 'vitest';
import { showsOperations } from './navigation';

const holder = (...owned: string[]) => ({
  can: (...required: string[]) => required.every((permission) => owned.includes(permission)),
});

describe('menu « Opérations »', () => {
  it('s’affiche pour le magasinier, qui n’a aucun droit de vente', () => {
    expect(
      showsOperations(holder('stores.read', 'products.read', 'inventory.read', 'inventory.manage')),
    ).toBe(true);
  });

  it('reste masqué sans aucun droit', () => {
    expect(showsOperations(holder())).toBe(false);
  });
});
