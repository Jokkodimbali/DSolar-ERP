import { randomUUID } from 'node:crypto';

/**
 * Les lignes n’ont pas de colonne de rang : on les relit triées par identifiant. Les identifiants
 * sont donc tirés au hasard, puis triés avant d’être attribués, pour suivre l’ordre de saisie.
 */
export function inEntryOrder<T>(lines: readonly T[]): (T & { id: string })[] {
  const ids = lines.map(() => randomUUID()).sort();
  return lines.map((line, index) => ({ ...line, id: ids[index]! }));
}
