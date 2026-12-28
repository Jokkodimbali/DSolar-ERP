/** Code d’unité enregistré → [singulier, pluriel]. Les symboles (kg) sont invariables. */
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

/** Accord en français : le pluriel commence à 2. */
export function plural(count: string | number, singular: string, many = `${singular}s`): string {
  return Math.abs(Number(count)) >= 2 ? many : singular;
}

/** Une unité libre, inconnue ici, s’affiche en minuscules. */
export function unitLabel(unit: string, quantity: string | number = 1): string {
  const known = UNITS[unit.trim().toUpperCase()];
  return known ? plural(quantity, known[0], known[1]) : unit.trim().toLocaleLowerCase('fr');
}

/** « 4.000 » → « 4 », « 1.500 » → « 1,5 ». */
export function frenchQuantity(value: string): string {
  return value
    .replace(/(\.\d*?)0+$/, '$1')
    .replace(/\.$/, '')
    .replace('.', ',');
}
