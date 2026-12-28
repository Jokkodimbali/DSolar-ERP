import { describe, expect, it } from 'vitest';
import { groupBySection, inSection, sectionFilters } from './sale-sections';

const product = (id: string) => ({ id, name: id });

describe('catalogue d’une vente', () => {
  it('range les produits par section, dans l’ordre du menu', () => {
    const families = {
      cable: 'electricity',
      panneau: 'solar',
      tube: 'plumbing',
      pompe: 'agricultural',
      onduleur: 'solar',
    } as const;
    const groups = groupBySection(
      ['cable', 'panneau', 'divers', 'tube', 'pompe', 'onduleur'].map(product),
      (id) => families[id as keyof typeof families],
    );

    expect(groups.map(({ title, products }) => [title, products.map(({ id }) => id)])).toEqual([
      ['Matériel solaire', ['panneau', 'onduleur']],
      ['Matériel agricole', ['pompe']],
      ['Matériel de plomberie', ['tube']],
      ['Matériel électrique', ['cable']],
      ['Autres produits', ['divers']],
    ]);
  });

  it('n’affiche pas de section vide', () => {
    expect(groupBySection([product('panneau')], () => 'solar').map(({ title }) => title)).toEqual([
      'Matériel solaire',
    ]);
  });
});

describe('filtre du catalogue par section', () => {
  const families: Record<string, 'solar' | 'plumbing' | null> = {
    panneau: 'solar',
    tube: 'plumbing',
    divers: null,
  };
  const products = ['panneau', 'tube', 'divers', 'nouveau'].map(product);
  const ids = (section: 'solar' | null) =>
    inSection(products, section, (id) => families[id]).map(({ id }) => id);

  it('propose « Tous » puis les quatre sections', () => {
    expect(sectionFilters.map(({ label }) => label)).toEqual([
      'Tous',
      'Solaire',
      'Agricole',
      'Plomberie',
      'Électricité',
    ]);
  });

  it('montre tout sans filtre', () => {
    expect(ids(null)).toEqual(['panneau', 'tube', 'divers', 'nouveau']);
  });

  it('cache les autres sections, même les articles déjà choisis', () => {
    // « nouveau » : section pas encore reçue, le serveur l’a déjà filtré.
    expect(ids('solar')).toEqual(['panneau', 'nouveau']);
  });
});
