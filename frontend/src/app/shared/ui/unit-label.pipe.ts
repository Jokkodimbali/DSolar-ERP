import { Pipe, type PipeTransform } from '@angular/core';

/** Code enregistré par le serveur → [singulier, pluriel]. Les symboles (m, kg, L) sont invariables. */
const UNITS: Readonly<Record<string, readonly [string, string]>> = {
  PIECE: ['pièce', 'pièces'],
  UNITE: ['unité', 'unités'],
  PANNEAU: ['panneau', 'panneaux'],
  KIT: ['kit', 'kits'],
  LOT: ['lot', 'lots'],
  PAIRE: ['paire', 'paires'],
  CARTON: ['carton', 'cartons'],
  METRE: ['mètre', 'mètres'],
  ROULEAU: ['rouleau', 'rouleaux'],
  SAC: ['sac', 'sacs'],
  KG: ['kg', 'kg'],
  LITRE: ['litre', 'litres'],
  BIDON: ['bidon', 'bidons'],
  BARRE: ['barre', 'barres'],
  BOITE: ['boîte', 'boîtes'],
};

/** « 4 PIECE » se lit « 4 pièces ». Une unité libre, inconnue ici, s’affiche en minuscules. */
export function unitLabel(unit: string, quantity: string | number = 1): string {
  const known = UNITS[unit.trim().toUpperCase()];
  if (!known) return unit.trim().toLocaleLowerCase('fr');
  return known[Math.abs(Number(quantity)) >= 2 ? 1 : 0];
}

@Pipe({ name: 'unitLabel', standalone: true })
export class UnitLabelPipe implements PipeTransform {
  transform(unit: string | null | undefined, quantity: string | number = 1): string {
    return unit ? unitLabel(unit, quantity) : '';
  }
}
