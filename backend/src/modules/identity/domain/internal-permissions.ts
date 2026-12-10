export const INTERNAL_PERMISSIONS = [
  'users.manage',
  'stores.read',
  'stores.manage',
  'products.read',
  'products.manage',
  'inventory.read',
  'inventory.manage',
  'sales.read',
  'sales.manage',
] as const;

export const INTERNAL_ROLES = ['ADMIN', 'MAGASINIER', 'COMMERCIAL'] as const;

/** Rôles qui voient tous les magasins actifs sans affectation individuelle. */
export const ALL_STORE_ROLES = ['ADMIN', 'COMMERCIAL'] as const;
