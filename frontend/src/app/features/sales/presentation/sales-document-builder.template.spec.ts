import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const template = readFileSync('src/app/features/sales/presentation/sales-document-builder.page.html', 'utf8');

describe('formulaire des documents de vente', () => {
  it('ne cherche que des champs de ligne à l’intérieur de la liste des produits', () => {
    const start = template.indexOf('formArrayName="lines"');
    const list = template.slice(start, template.indexOf('</section>', start));
    const names = [...list.matchAll(/formControlName="(\w+)"/g)].map((match) => match[1]);

    expect(names).toEqual(['quantity', 'discount']);
  });
});

describe('catalogue de la page de vente', () => {
  const styles = readFileSync('src/app/features/sales/presentation/sales-document-builder.page.css', 'utf8');

  it('affiche le nom des produits en entier', () => {
    const rule = styles.slice(styles.indexOf('.document-product-option-copy strong {'));
    expect(rule.slice(0, rule.indexOf('}'))).not.toMatch(/ellipsis|nowrap/);
  });

  it('laisse chaque carte grandir avec son nom au lieu de l’écraser', () => {
    const rule = styles.slice(styles.indexOf('.document-product-catalog {'));
    expect(rule.slice(0, rule.indexOf('}'))).toContain('grid-auto-rows: max-content;');
  });

  it('nomme chaque section du catalogue', () => {
    expect(template).toContain('@for (section of productSections(); track section.title)');
    expect(template).toContain('{{ section.title }}');
  });

  it('filtre le catalogue avec un bouton par section', () => {
    expect(template).toContain('@for (filter of sectionFilters; track filter.label)');
    expect(template).toContain('[attr.aria-pressed]="productSection() === filter.value"');
    expect(template).toContain('(click)="selectSection(filter.value)"');
  });
});
