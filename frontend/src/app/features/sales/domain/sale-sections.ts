import { PRODUCT_FAMILIES, type ProductFamilyKey } from '../../products/domain/product-family';

export type Section = Exclude<ProductFamilyKey, 'all'>;

const sections: readonly Section[] = ['solar', 'agricultural', 'plumbing', 'electricity'];

export const isSection = (value: unknown): value is Section => sections.includes(value as Section);

export const sectionFilters: readonly { value: Section | null; label: string }[] = [
  { value: null, label: 'Tous' },
  { value: 'solar', label: 'Solaire' },
  { value: 'agricultural', label: 'Agricole' },
  { value: 'plumbing', label: 'Plomberie' },
  { value: 'electricity', label: 'Électricité' },
];

/** Une section encore inconnue reste visible : le serveur a déjà filtré la page reçue. */
export function inSection<T extends { readonly id: string }>(
  products: readonly T[],
  section: Section | null,
  sectionOf: (id: string) => Section | null | undefined,
): T[] {
  return products.filter((product) => {
    const own = sectionOf(product.id);
    return !section || own === undefined || own === section;
  });
}

/** Range les produits d’une vente par section, dans l’ordre du menu. */
export function groupBySection<T extends { readonly id: string }>(
  products: readonly T[],
  sectionOf: (id: string) => Section | null | undefined,
): { title: string; products: T[] }[] {
  return [...sections, null]
    .map((section) => ({
      title: section ? PRODUCT_FAMILIES[section].title : 'Autres produits',
      products: products.filter((product) => (sectionOf(product.id) ?? null) === section),
    }))
    .filter((group) => group.products.length);
}
