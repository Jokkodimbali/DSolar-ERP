// Chasses Helvetica (millièmes d'em) pour les caractères 32 à 126.
const WIDTHS = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556,
  556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278,
  500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469,
  556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500,
  278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
];

export function textWidth(value: string, size: number, bold = false): number {
  let total = 0;
  for (const char of value.normalize('NFD').replace(/\p{M}/gu, '')) {
    total += WIDTHS[char.charCodeAt(0) - 32] ?? 556;
  }
  return (total * size * (bold ? 1.06 : 1)) / 1000;
}

/** Abrège avec « ... » (les polices PDF de base n'ont pas tous les caractères de ponctuation). */
export function fitText(value: string, width: number, size: number, bold = false): string {
  if (textWidth(value, size, bold) <= width) return value;
  let end = value.length;
  while (end > 1 && textWidth(value.slice(0, end) + '...', size, bold) > width) end--;
  return value.slice(0, end).trimEnd() + '...';
}

/** Découpe aux espaces pour que chaque ligne tienne dans la largeur. */
export function wrapText(value: string, width: number, size: number): string[] {
  const lines: string[] = [];
  let current = '';
  for (const word of value.split(' ')) {
    const next = current ? current + ' ' + word : word;
    if (current && textWidth(next, size) > width) {
      lines.push(current);
      current = word;
    } else current = next;
  }
  if (current) lines.push(current);
  return lines.map((line) => fitText(line, width, size));
}
