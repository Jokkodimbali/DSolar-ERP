import { PdfImage } from '../../../shared/pdf-image';
import { drawPdfImage, PDF_LOGO_RADIUS, roundedPdfRect } from '../../../shared/pdf-drawing';
import { CommercialDocument, CompanyDocumentIdentity } from '../application/sales-documents.port';
import { pdfText, renderPdfPages } from './text-pdf';

const PAGE_WIDTH = 595;
const TABLE_TOP = 574;
// Keep totals and payment details clear of the signature block on the final page.
const LAST_ROW_BOTTOM = 314;
const REGULAR_ROW_BOTTOM = 70;
const SIGNATURE_ZONE = { x: 36, y: 90, width: 523, height: 80 };
export const COLORS = {
  header: '0.10 0.23 0.21',
  table: '0.12 0.30 0.25',
  accent: '0.05 0.46 0.43',
  mint: '0.86 0.95 0.91',
  pale: '0.95 0.97 0.96',
  white: '1 1 1',
  ink: '0.13 0.23 0.19',
  muted: '0.38 0.48 0.42',
  line: '0.83 0.89 0.85',
};

type PreparedLine = {
  row: CommercialDocument['lines'][number];
  name: string[];
  height: number;
};

export function numberFr(value: string): string {
  const [whole, decimals] = value.split('.');
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + (decimals === undefined ? '' : ',' + decimals);
}

/** « 1,000 » se lit « mille » : les quantités s’impriment sans zéros décimaux inutiles. */
export function quantityFr(value: string): string {
  return numberFr(value.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, ''));
}

function rateFr(value: string): string {
  const [whole = '0', fraction = ''] = value.split('.');
  const trimmed = fraction.replace(/0+$/, '');
  return trimmed ? whole + ',' + trimmed : whole;
}

export function formatPdfDate(value: Date | null, timeZone = 'Africa/Dakar'): string {
  return value
    ? new Intl.DateTimeFormat('fr-FR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        timeZone,
      }).format(value)
    : 'Non émis';
}

export function wrap(value: string, width: number): string[] {
  const words = value.replace(/\s+/g, ' ').trim().split(' ');
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const chunks = word.match(new RegExp('.{1,' + width + '}', 'g')) ?? [''];
    for (const chunk of chunks) {
      if (current && current.length + chunk.length + 1 > width) {
        lines.push(current);
        current = '';
      }
      current += (current ? ' ' : '') + chunk;
    }
  }
  if (current) lines.push(current);
  return lines.length ? lines : [''];
}

function readableSize(size: number, enabled: boolean): number {
  return enabled ? Number((size * 1.2).toFixed(1)) : size;
}

export const rect = (x: number, y: number, width: number, height: number, color: string) =>
  'q ' + color + ' rg ' + x + ' ' + y + ' ' + width + ' ' + height + ' re f Q';
export const stroke = (x: number, y: number, width: number, height: number, color: string) =>
  'q ' + color + ' RG 0.7 w ' + x + ' ' + y + ' ' + width + ' ' + height + ' re S Q';
export const rule = (x1: number, y: number, x2: number, color: string) =>
  'q ' + color + ' RG 0.7 w ' + x1 + ' ' + y + ' m ' + x2 + ' ' + y + ' l S Q';
export const label = (value: string, x: number, y: number, size = 8, color = COLORS.ink, bold = false) =>
  'q ' + color + ' rg ' + pdfText(value, x, y, size, bold ? 'F3' : 'F2') + ' Q';
export const right = (value: string, edge: number, y: number, size = 8, color = COLORS.ink, bold = false) =>
  label(value, edge - value.length * size * 0.53, y, size, color, bold);
const rightFit = (
  value: string,
  left: number,
  edge: number,
  y: number,
  maxSize = 8,
  color = COLORS.ink,
  bold = false,
) => right(value, edge, y, Math.min(maxSize, (edge - left) / (value.length * 0.53)), color, bold);

function initials(value: string): string {
  return (
    (value.match(/[\p{L}\p{N}]+/gu) ?? [])
      .slice(0, 2)
      .map((word) => word.charAt(0).toUpperCase())
      .join('') || 'E'
  );
}

function prepareLines(document: CommercialDocument, largeText: boolean): PreparedLine[] {
  const nameWidth = largeText ? 45 : 52;
  const nameLeading = 9;
  return document.lines.map((row) => {
    const name = wrap(row.name, nameWidth);
    // La remise figure sous l’article : le client voit d’où vient le montant.
    if (Number(row.discount) > 0) name.push('Remise : ' + numberFr(row.discount) + ' FCFA');
    const padding = largeText ? 16 : 17;
    return {
      row,
      name,
      height: Math.max(largeText ? 37 : 36, padding + name.length * nameLeading),
    };
  });
}

function paginate(lines: PreparedLine[], tableTop = TABLE_TOP): PreparedLine[][] {
  const pages: PreparedLine[][] = [];
  let start = 0;
  while (start < lines.length) {
    let bottom = tableTop;
    let end = start;
    while (end < lines.length && bottom - lines[end].height >= REGULAR_ROW_BOTTOM) {
      bottom -= lines[end].height;
      end++;
    }
    if (end === start) end = start + 1;
    if (end === lines.length && bottom < LAST_ROW_BOTTOM) {
      let lastStart = end;
      let lastHeight = 0;
      while (lastStart > start && lastHeight + lines[lastStart - 1].height <= tableTop - LAST_ROW_BOTTOM) {
        lastStart--;
        lastHeight += lines[lastStart].height;
      }
      if (lastStart > start && lastStart < end) {
        pages.push(lines.slice(start, lastStart));
        start = lastStart;
        continue;
      }
    }
    pages.push(lines.slice(start, end));
    start = end;
  }
  return pages.length ? pages : [[]];
}

export function heading(
  company: CompanyDocumentIdentity,
  title: string,
  status: string,
  reference: string,
  issuedDate: string,
  logo?: PdfImage,
  largeText = false,
): string[] {
  const size = (value: number) => readableSize(value, largeText);
  const result = [
    rect(0, 714, PAGE_WIDTH, 128, COLORS.header),
    rect(0, 710, PAGE_WIDTH, 4, COLORS.accent),
    roundedPdfRect({ x: 32, y: 748, width: 78, height: 58, radius: PDF_LOGO_RADIUS }, COLORS.white),
  ];
  if (logo) {
    result.push(
      drawPdfImage('Logo', logo, {
        area: { x: 34, y: 750, width: 74, height: 54 },
        clip: { x: 32, y: 748, width: 78, height: 58, radius: PDF_LOGO_RADIUS },
      }),
    );
  } else {
    result.push(
      label(initials(company.tradeName || company.legalName), 66, 774, size(14), COLORS.accent, true),
    );
  }
  const name = company.tradeName || company.legalName || 'Entreprise';
  const nameLines = wrap(name, largeText ? 34 : 39).slice(0, 2);
  nameLines.forEach((line, index) =>
    result.push(label(line, 130, 797 - index * (largeText ? 14 : 13), size(12), COLORS.white, true)),
  );
  const contacts = [
    company.tradeName && company.tradeName !== company.legalName ? company.legalName : '',
    company.shareCapital ? 'Capital social : ' + numberFr(company.shareCapital) + ' FCFA' : '',
    company.address,
    [company.phone, ...(company.additionalPhones ?? []), company.email].filter(Boolean).join(' · '),
    [
      company.taxId ? 'NINEA ' + company.taxId : '',
      company.registrationNumber ? 'RCCM ' + company.registrationNumber : '',
    ]
      .filter(Boolean)
      .join(' · '),
  ].filter(Boolean);
  const contactWidth = largeText ? 64 : 75;
  const contactLeading = largeText ? 8.5 : 8;
  let contactY = 771;
  contacts.forEach((contact) => {
    wrap(contact, contactWidth).forEach((line) => {
      result.push(label(line, 130, contactY, size(7.2), '0.81 0.91 0.85'));
      contactY -= contactLeading;
    });
  });
  result.push(rect(423, 786, 136, 23, COLORS.mint));
  result.push(label(title, 433, 794, size(title.length > 20 ? 8 : 9), COLORS.ink, true));
  result.push(label(wrap(reference, 24)[0], 423, 765, size(10), COLORS.white, true));
  const draft = status.includes('BROUILLON');
  result.push(label('DATE : ' + issuedDate, 423, 747, size(7), '0.81 0.91 0.85'));
  wrap(draft ? 'APERÇU · BROUILLON' : 'STATUT : ' + status, largeText ? 23 : 34)
    .slice(0, 2)
    .forEach((line, index) => result.push(label(line, 423, 731 - index * 9, size(7), '0.81 0.91 0.85')));
  return result;
}

function information(
  document: CommercialDocument,
  largeText: boolean,
): { commands: string[]; tableTop: number } {
  const size = (value: number) => readableSize(value, largeText);
  const black = '0 0 0';
  const addressLines = document.customer.address
    ? wrap('Adresse : ' + document.customer.address, largeText ? 50 : 72)
    : [];
  const deliveryAddressLines = document.deliveryAddress
    ? wrap('Adresse de livraison : ' + document.deliveryAddress, largeText ? 50 : 72)
    : [];
  const emailLines = document.customer.email
    ? wrap('E-mail : ' + document.customer.email, largeText ? 40 : 43)
    : [];
  const customerLineCount = Math.max(addressLines.length, emailLines.length);
  const contactLineCount = customerLineCount + deliveryAddressLines.length;
  const contactLeading = largeText ? 11 : 10;
  const shift = Math.max(0, contactLineCount - 2) * contactLeading;
  const panelBottom = 604 - shift;
  const tableTop = TABLE_TOP - shift;
  const tableHeaderBottom = 579 - shift;
  const taxLineY = 612 - shift;
  const result = [
    rect(36, panelBottom, 523, 86 + shift, COLORS.pale),
    label('CLIENT', 47, 675, size(8), black, true),
    label(wrap(document.customer.name, largeText ? 42 : 64)[0], 47, 657, size(10), black, true),
  ];
  if (document.customer.phone)
    result.push(right('Téléphone : ' + document.customer.phone, 547, 657, size(8), black));

  for (let index = 0; index < contactLineCount; index++) {
    const y = 640 - index * contactLeading;
    if (index < customerLineCount) {
      if (addressLines[index]) result.push(label(addressLines[index], 47, y, size(8), black));
      if (emailLines[index]) result.push(right(emailLines[index], 547, y, size(8), black));
    } else {
      result.push(label(deliveryAddressLines[index - customerLineCount], 47, y, size(8), black));
    }
  }
  if (document.customer.taxId)
    result.push(label('NINEA ' + document.customer.taxId, 47, taxLineY, size(8), black));
  if (document.expiresAt)
    result.push(
      right(
        'Validité : ' + formatPdfDate(document.expiresAt, document.company?.timeZone),
        547,
        taxLineY,
        size(8),
        black,
      ),
    );
  if (document.createdBy)
    result.push(
      right('Facture créée par : ' + wrap(document.createdBy, 40)[0], 547, taxLineY, size(8), black),
    );
  result.push(rect(36, tableHeaderBottom, 523, 26, COLORS.table));
  result.push(label('DÉSIGNATION', 47, tableHeaderBottom + 9, size(7.4), COLORS.white, true));
  result.push(right('QTÉ', 300, tableHeaderBottom + 9, size(7.4), COLORS.white, true));
  result.push(right('P.U. HT', 380, tableHeaderBottom + 9, size(7.4), COLORS.white, true));
  result.push(right('TVA', 468, tableHeaderBottom + 9, size(7.4), COLORS.white, true));
  result.push(right('PRIX TTC', 550, tableHeaderBottom + 9, size(7.4), COLORS.white, true));
  return { commands: result, tableTop };
}

function drawRows(
  rows: PreparedLine[],
  largeText: boolean,
  tableTop = TABLE_TOP,
): { commands: string[]; bottom: number } {
  const size = (value: number) => readableSize(value, largeText);
  const commands: string[] = [];
  let top = tableTop;
  rows.forEach((item, index) => {
    const bottom = top - item.height;
    if (index % 2 === 1) commands.push(rect(36, bottom, 523, item.height, COLORS.pale));
    commands.push(rule(36, bottom, 559, COLORS.line));
    let y = top - (largeText ? 13 : 14);
    item.name.forEach((line) => {
      commands.push(label(line, 47, y, size(8), COLORS.ink, true));
      y -= largeText ? 9 : 9;
    });
    commands.push(rightFit(quantityFr(item.row.quantity), 262, 300, top - (largeText ? 20 : 19), size(7.8)));
    commands.push(rightFit(numberFr(item.row.unitPrice), 306, 380, top - (largeText ? 20 : 19), size(7.4)));
    commands.push(
      rightFit(
        rateFr(item.row.taxRate) + ' %',
        385,
        468,
        top - (largeText ? 16 : 15),
        size(7),
        COLORS.ink,
        true,
      ),
    );
    commands.push(
      rightFit(
        item.row.taxAmount ? numberFr(item.row.taxAmount) + ' FCFA' : '—',
        385,
        468,
        top - (largeText ? 27 : 25),
        size(6.5),
        COLORS.muted,
      ),
    );
    commands.push(
      rightFit(numberFr(item.row.total), 473, 550, top - (largeText ? 20 : 19), size(7.2), COLORS.ink, true),
    );
    top = bottom;
  });
  return { commands, bottom: top };
}

function finalSection(
  document: CommercialDocument,
  company: CompanyDocumentIdentity,
  rowBottom: number,
  stamp?: PdfImage,
  signature?: PdfImage,
  largeText = false,
): string[] {
  const size = (value: number) => readableSize(value, largeText);
  const result: string[] = [];
  const totalBottom = Math.min(rowBottom - 94, 345);
  if (document.totalHt !== undefined)
    result.push(
      right(
        'Total HT  ' + numberFr(document.totalHt) + ' FCFA',
        550,
        totalBottom + 81,
        size(8),
        COLORS.muted,
      ),
    );
  if (document.totalTax !== undefined)
    result.push(
      right('TVA  ' + numberFr(document.totalTax) + ' FCFA', 550, totalBottom + 66, size(8), COLORS.muted),
    );
  result.push(rect(36, totalBottom, 523, 52, COLORS.mint));
  result.push(rect(36, totalBottom, 4, 52, COLORS.accent));
  result.push(
    label(
      'TOTAL TTC : ' + numberFr(document.totalTtc) + ' FCFA',
      49,
      totalBottom + 22,
      size(13),
      COLORS.ink,
      true,
    ),
  );
  if (document.kind === 'PROFORMA')
    result.push(
      label(
        'Montants à confirmer lors de la validation du devis.',
        36,
        totalBottom - 14,
        size(7.5),
        COLORS.muted,
      ),
    );
  if (company.bankName || company.bankAccount) {
    result.push(label('RÈGLEMENT', 36, totalBottom - 30, size(7), COLORS.muted, true));
    result.push(
      label(
        wrap([company.bankName, company.bankAccount].filter(Boolean).join(' · '), 105)[0],
        105,
        totalBottom - 30,
        size(8),
        COLORS.ink,
      ),
    );
  }
  result.push(...signatureZone(stamp, signature, largeText));
  return result;
}

export function signatureZone(stamp?: PdfImage, signature?: PdfImage, largeText = false): string[] {
  const size = (value: number) => readableSize(value, largeText);
  const result: string[] = [];
  result.push(
    rect(SIGNATURE_ZONE.x, SIGNATURE_ZONE.y, SIGNATURE_ZONE.width, SIGNATURE_ZONE.height, COLORS.pale),
  );
  result.push(
    stroke(SIGNATURE_ZONE.x, SIGNATURE_ZONE.y, SIGNATURE_ZONE.width, SIGNATURE_ZONE.height, COLORS.line),
  );
  result.push(
    label(
      "CACHET ET SIGNATURE DE L'ENTREPRISE",
      SIGNATURE_ZONE.x + 11,
      SIGNATURE_ZONE.y + SIGNATURE_ZONE.height - 12,
      size(9),
      COLORS.muted,
      true,
    ),
  );
  if (stamp) {
    const scale = Math.min(190 / stamp.width, 50 / stamp.height);
    const width = Number((stamp.width * scale).toFixed(3));
    const height = Number((stamp.height * scale).toFixed(3));
    result.push(
      'q ' +
        width +
        ' 0 0 ' +
        height +
        ' 52 ' +
        (SIGNATURE_ZONE.y + 5 + (50 - height) / 2).toFixed(3) +
        ' cm /Stamp Do Q',
    );
  }
  if (signature) {
    const scale = Math.min(190 / signature.width, 50 / signature.height);
    const width = Number((signature.width * scale).toFixed(3));
    const height = Number((signature.height * scale).toFixed(3));
    result.push(
      'q ' +
        width +
        ' 0 0 ' +
        height +
        ' 330 ' +
        (SIGNATURE_ZONE.y + 5 + (50 - height) / 2).toFixed(3) +
        ' cm /Signature Do Q',
    );
  }
  if (!stamp && !signature) result.push(rule(47, 130, 547, COLORS.line));
  return result;
}

export function footer(
  company: CompanyDocumentIdentity,
  reference: string,
  page: number,
  count: number,
  largeText: boolean,
): string[] {
  const size = (value: number) => readableSize(value, largeText);
  const result = [rule(36, 80, 559, COLORS.line)];
  wrap(company.documentFooter, 105)
    .slice(0, 5)
    .forEach((line, index) => result.push(label(line, 36, 67 - index * 9, size(6.8), COLORS.muted)));
  result.push(label(wrap(company.legalName || company.tradeName, 70)[0], 36, 15, size(7), COLORS.muted));
  result.push(right(reference + ' · Page ' + page + ' / ' + count, 559, 15, size(7), COLORS.muted));
  return result;
}

export function renderCommercialPdf(
  document: CommercialDocument,
  company: CompanyDocumentIdentity,
  title: string,
  status: string,
  logo?: PdfImage,
  stamp?: PdfImage,
  signature?: PdfImage,
): string {
  const largeText = document.kind === 'PROFORMA';
  const info = information(document, largeText);
  const pages = paginate(prepareLines(document, largeText), info.tableTop);
  const issuedDate = formatPdfDate(
    document.issuedAt ?? (document.status === 'DRAFT' ? new Date() : null),
    company.timeZone,
  );
  const contents = pages.map((rows, index) => {
    const last = index === pages.length - 1;
    const drawn = drawRows(rows, largeText, info.tableTop);
    return (
      [
        ...heading(company, title, status, document.number, issuedDate, logo, largeText),
        ...info.commands,
        ...drawn.commands,
        ...(last
          ? finalSection(document, company, drawn.bottom, stamp, signature, largeText)
          : [
              label(
                'Suite du document à la page suivante',
                36,
                58,
                readableSize(7.5, largeText),
                COLORS.muted,
              ),
            ]),
        ...(last
          ? footer(company, document.number, index + 1, pages.length, largeText)
          : [
              rule(36, 45, 559, COLORS.line),
              label(company.legalName || company.tradeName, 36, 27, readableSize(7, largeText), COLORS.muted),
              right(
                document.number + ' · Page ' + (index + 1) + ' / ' + pages.length,
                559,
                27,
                readableSize(7, largeText),
                COLORS.muted,
              ),
            ]),
      ].join('\n') + '\n'
    );
  });
  return renderPdfPages(contents, logo, stamp, signature);
}
