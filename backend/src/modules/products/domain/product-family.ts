export const PRODUCT_FAMILY_ROOT_CODES = {
  solar: 'DSOLAR-FAMILY-SOLAR',
  agricultural: 'DSOLAR-FAMILY-AGRICULTURE',
  plumbing: 'DSOLAR-FAMILY-PLUMBING',
  electricity: 'DSOLAR-FAMILY-ELECTRICITY',
} as const;

export type ProductFamilyKey = keyof typeof PRODUCT_FAMILY_ROOT_CODES;
export const PRODUCT_FAMILY_KEYS = Object.keys(PRODUCT_FAMILY_ROOT_CODES) as ProductFamilyKey[];

/** Fiche technique qui désigne la section d’un produit sans catégorie. */
export const PRODUCT_TYPE_KEYS: Record<ProductFamilyKey, string> = {
  solar: 'solar_product_type',
  agricultural: 'agri_product_type',
  plumbing: 'plumbing_product_type',
  electricity: 'electricity_product_type',
};
