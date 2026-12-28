import { DestroyRef, Directive, ElementRef, inject, type AfterViewInit } from '@angular/core';

/** Titre de colonne de chaque cellule ; vide pour une cellule qui couvre plusieurs colonnes. */
export function columnLabels(headers: readonly string[], spans: readonly number[]): string[] {
  let column = 0;
  return spans.map((span) => {
    const label = span === 1 ? (headers[column] ?? '') : '';
    column += span;
    return label;
  });
}

function setAttribute(element: Element, name: string, value: string): void {
  if (element.getAttribute(name) !== value) element.setAttribute(name, value);
}

function labelTable(table: HTMLTableElement): void {
  const headers = Array.from(table.tHead?.rows[0]?.cells ?? []).flatMap((cell) => [
    cell.textContent.trim(),
    ...Array<string>(cell.colSpan - 1).fill(''),
  ]);
  // Sur téléphone les lignes deviennent des fiches : les rôles gardent le tableau lisible au lecteur d’écran.
  setAttribute(table, 'role', 'table');
  for (const section of [table.tHead, ...Array.from(table.tBodies), table.tFoot]) {
    if (!section) continue;
    setAttribute(section, 'role', 'rowgroup');
    for (const row of Array.from(section.rows)) {
      setAttribute(row, 'role', 'row');
      const cells = Array.from(row.cells);
      const labels = columnLabels(
        headers,
        cells.map((cell) => cell.colSpan),
      );
      cells.forEach((cell, index) => {
        const header = cell.tagName === 'TH';
        setAttribute(
          cell,
          'role',
          header ? (section === table.tHead ? 'columnheader' : 'rowheader') : 'cell',
        );
        if (section !== table.tHead) setAttribute(cell, 'data-label', labels[index] ?? '');
      });
    }
  }
}

/** Recopie les titres de colonne dans les cellules, pour l’affichage en fiches sur téléphone. */
@Directive({ selector: '[appTableLabels]' })
export class TableLabelsDirective implements AfterViewInit {
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly destroy = inject(DestroyRef);
  private frame = 0;

  ngAfterViewInit(): void {
    const label = (): void => {
      this.frame = 0;
      this.element.querySelectorAll('table').forEach(labelTable);
    };
    const observer = new MutationObserver(() => {
      this.frame ||= requestAnimationFrame(label);
    });
    observer.observe(this.element, { childList: true, subtree: true });
    label();
    this.destroy.onDestroy(() => {
      observer.disconnect();
      cancelAnimationFrame(this.frame);
    });
  }
}
