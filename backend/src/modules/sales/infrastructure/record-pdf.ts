// Avoir, bon de livraison et reçu : même en-tête que la facture, contenu en tableau.
import { PdfImage } from '../../../shared/pdf-image';
import { textWidth } from '../../../shared/pdf-text-width';
import { CompanyDocumentIdentity } from '../application/sales-documents.port';
import { COLORS, footer, heading, label, rect, rule, signatureZone, stroke, wrap } from './commercial-pdf';
import { renderPdfPages } from './text-pdf';

export interface RecordColumn {
  title: string;
  width: number;
  align?: 'right';
}

export interface RecordContent {
  customer: { name: string; details: string[] };
  references: [string, string][];
  columns: RecordColumn[];
  /** La première cellule peut porter une seconde ligne (référence produit). */
  rows: { cells: string[]; detail?: string }[];
  totals: [string, string][];
  notes: string[];
  /** 'company' : cachet de l'entreprise ; 'delivery' : livreur et réceptionnaire. */
  signatures: 'company' | 'delivery';
}

const LEFT = 36;
const WIDTH = 523;
const BOTTOM = 108;
/** Place réservée sous le tableau pour les totaux, les mentions et les signatures. */
const CLOSING_TOP = 330;

const alignRight = (text: string, edge: number, y: number, size = 8, color = COLORS.ink, bold = false) =>
  label(text, edge - textWidth(text, size, bold), y, size, color, bold);

function panels(content: RecordContent): { commands: string[]; bottom: number } {
  const details = content.customer.details.flatMap((value) => wrap(value, 52));
  const references = content.references.flatMap(([name, value]) =>
    wrap(value, 30).map((line, index) => [index ? '' : name, line] as const),
  );
  const height = Math.max(46 + details.length * 11, 34 + references.length * 13);
  const bottom = 692 - height;
  const commands = [
    rect(LEFT, bottom, 300, height, COLORS.pale),
    rect(346, bottom, 213, height, COLORS.pale),
    label('CLIENT', 47, 675, 8, COLORS.accent, true),
    label(wrap(content.customer.name, 46)[0], 47, 658, 11, COLORS.ink, true),
    ...details.map((line, index) => label(line, 47, 643 - index * 11, 8)),
    label('RÉFÉRENCES', 357, 675, 8, COLORS.accent, true),
    ...references.flatMap(([name, value], index) => {
      const y = 658 - index * 13;
      return [label(name, 357, y, 8, COLORS.muted), alignRight(value, 548, y, 8, COLORS.ink, true)];
    }),
  ];
  return { commands, bottom };
}

function columnsAt(columns: RecordColumn[]): (RecordColumn & { x: number })[] {
  let x = LEFT;
  return columns.map((column) => {
    const placed = { ...column, x };
    x += column.width;
    return placed;
  });
}

function prepare(content: RecordContent) {
  const columns = columnsAt(content.columns);
  return content.rows.map((row) => {
    const cells = row.cells.map((cell, index) =>
      wrap(cell, Math.max(6, Math.floor((columns[index].width - 16) / 4.6))),
    );
    const detail = row.detail ? 1 : 0;
    const lines = Math.max(cells[0].length + detail, ...cells.map((cell) => cell.length));
    return { cells, detail: row.detail, height: 14 + lines * 11 };
  });
}

function table(content: RecordContent, rows: ReturnType<typeof prepare>, top: number): string[] {
  const columns = columnsAt(content.columns);
  const commands = [rect(LEFT, top - 24, WIDTH, 24, COLORS.table)];
  columns.forEach((column) =>
    commands.push(
      column.align
        ? alignRight(column.title, column.x + column.width - 9, top - 16, 7.4, COLORS.white, true)
        : label(column.title, column.x + 9, top - 16, 7.4, COLORS.white, true),
    ),
  );
  let y = top - 24;
  rows.forEach((row, index) => {
    if (index % 2 === 1) commands.push(rect(LEFT, y - row.height, WIDTH, row.height, COLORS.pale));
    commands.push(rule(LEFT, y - row.height, LEFT + WIDTH, COLORS.line));
    row.cells.forEach((cell, column) => {
      const { x, width, align } = columns[column];
      cell.forEach((line, position) =>
        commands.push(
          align
            ? alignRight(line, x + width - 9, y - 15 - position * 11)
            : label(line, x + 9, y - 15 - position * 11, 8, COLORS.ink, column === 0),
        ),
      );
    });
    if (row.detail) commands.push(label(row.detail, 45, y - 15 - row.cells[0].length * 11, 7, COLORS.muted));
    y -= row.height;
  });
  return commands;
}

function closing(content: RecordContent, top: number, stamp?: PdfImage, signature?: PdfImage): string[] {
  const commands: string[] = [];
  let y = top - 18;
  content.totals.forEach(([name, value], index) => {
    const last = index === content.totals.length - 1;
    const text = name + ' : ' + value;
    if (last) {
      const left = Math.min(300, 548 - textWidth(text, 11.5, true) - 16);
      commands.push(
        rect(left, y - 12, 559 - left, 28, COLORS.mint),
        rect(left, y - 12, 4, 28, COLORS.accent),
      );
      commands.push(alignRight(text, 548, y - 2, 11.5, COLORS.ink, true));
      y -= 30;
    } else {
      commands.push(alignRight(text, 548, y, 8.5, COLORS.muted));
      y -= 16;
    }
  });
  content.notes
    .flatMap((note) => wrap(note, 105))
    .slice(0, 6)
    .forEach((line, index) => commands.push(label(line, LEFT, y - 6 - index * 11, 7.8, COLORS.muted)));
  if (content.signatures === 'company') return [...commands, ...signatureZone(stamp, signature)];
  for (const [title, x] of [
    ['LIVRÉ PAR', LEFT],
    ['REÇU PAR', 303],
  ] as const) {
    commands.push(rect(x, 90, 256, 92, COLORS.pale), stroke(x, 90, 256, 92, COLORS.line));
    commands.push(label(title, x + 11, 168, 9, COLORS.muted, true));
    commands.push(label('Nom :', x + 11, 148, 8), label('Date et signature :', x + 11, 132, 8));
  }
  return commands;
}

export function renderRecordPdf(
  company: CompanyDocumentIdentity,
  title: string,
  status: string,
  reference: string,
  issuedDate: string,
  content: RecordContent,
  logo?: PdfImage,
  stamp?: PdfImage,
  signature?: PdfImage,
): string {
  const info = panels(content);
  const top = info.bottom - 14;
  const rows = prepare(content);
  const height = (list: typeof rows) => 24 + list.reduce((sum, row) => sum + row.height, 0);
  const pages: (typeof rows)[] = [[]];
  for (const row of rows) {
    const page = pages[pages.length - 1];
    if (page.length && top - height([...page, row]) < BOTTOM) pages.push([row]);
    else page.push(row);
  }
  // Les totaux et les signatures ne doivent jamais recouvrir le tableau.
  if (top - height(pages[pages.length - 1]) < CLOSING_TOP) pages.push([]);
  const contents = pages.map((page, index) => {
    const last = index === pages.length - 1;
    return (
      [
        ...heading(company, title, status, reference, issuedDate, logo),
        ...info.commands,
        ...(page.length ? table(content, page, top) : []),
        ...(last
          ? closing(content, page.length ? top - height(page) : top, stamp, signature)
          : [label('Suite du document à la page suivante', LEFT, 94, 7.5, COLORS.muted)]),
        ...footer(company, reference, index + 1, pages.length, false),
      ].join('\n') + '\n'
    );
  });
  return renderPdfPages(contents, logo, stamp, signature);
}
