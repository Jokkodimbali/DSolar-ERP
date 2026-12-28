import { describe, expect, it } from 'vitest';
import { columnLabels } from './table-labels.directive';

describe('columnLabels', () => {
  it('donne à chaque cellule le titre de sa colonne', () => {
    expect(columnLabels(['Client', 'Total', 'Actions'], [1, 1, 1])).toEqual(['Client', 'Total', 'Actions']);
  });

  it('ne nomme pas une cellule qui couvre plusieurs colonnes et garde le décalage', () => {
    expect(columnLabels(['Type', 'Date', 'Montant'], [2, 1])).toEqual(['', 'Montant']);
  });
});
