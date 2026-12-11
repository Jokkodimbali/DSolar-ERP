import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const template = readFileSync('src/app/features/sales/presentation/sales-document-builder.page.html', 'utf8');

describe('formulaire des documents de vente', () => {
  it('ne cherche que des champs de ligne à l’intérieur de la liste des produits', () => {
    const start = template.indexOf('formArrayName="lines"');
    const list = template.slice(start, template.indexOf('</section>', start));
    const names = [...list.matchAll(/formControlName="(\w+)"/g)].map((match) => match[1]);

    expect(names).toEqual(['quantity']);
  });
});
