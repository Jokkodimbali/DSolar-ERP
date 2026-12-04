import { PdfImage } from '../../../shared/pdf-image';
import { CommercialDocument, CompanyDocumentIdentity } from '../application/sales-documents.port';
import { pdfText, renderPdfPages } from './text-pdf';

const PAGE_WIDTH = 595;
const TABLE_TOP = 574;
const LAST_ROW_BOTTOM = 332;
const REGULAR_ROW_BOTTOM = 70;
const COLORS = {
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
  detail: string[];
  height: number;
};

export function numberFr(value: string): string {
  const [whole, decimals] = value.split('.');
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + (decimals === undefined ? '' : ',' + decimals);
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

function wrap(value: string, width: number): string[] {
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

const rect = (x: number, y: number, width: number, height: number, color: string) =>
  'q ' + color + ' rg ' + x + ' ' + y + ' ' + width + ' ' + height + ' re f Q';
const stroke = (x: number, y: number, width: number, height: number, color: string) =>
  'q ' + color + ' RG 0.7 w ' + x + ' ' + y + ' ' + width + ' ' + height + ' re S Q';
const rule = (x1: number, y: number, x2: number, color: string) =>
  'q ' + color + ' RG 0.7 w ' + x1 + ' ' + y + ' m ' + x2 + ' ' + y + ' l S Q';
const label = (value: string, x: number, y: number, size = 8, color = COLORS.ink, bold = false) =>
  'q ' + color + ' rg ' + pdfText(value, x, y, size, bold ? 'F3' : 'F2') + ' Q';
const right = (value: string, edge: number, y: number, size = 8, color = COLORS.ink, bold = false) =>
  label(value, edge - value.length * size * 0.53, y, size, color, bold);

function initials(value: string): string {
  return (
    (value.match(/[\p{L}\p{N}]+/gu) ?? [])
      .slice(0, 2)
      .map((word) => word.charAt(0).toUpperCase())
      .join('') || 'E'
  );
}

function prepareLines(document: CommercialDocument): PreparedLine[] {
  return document.lines.map((row) => {
    const name = wrap(row.sku + ' · ' + row.name, 52);
    const tax = row.taxAmount === undefined ? '' : ' · taxe ' + numberFr(row.taxAmount);
    const detail = wrap(
      'Remise HT ' + numberFr(row.discount) + ' · TVA ' + numberFr(row.taxRate) + ' %' + tax,
      64,
    );
    return { row, name, detail, height: Math.max(36, 12 + name.length * 9 + detail.length * 8 + 5) };
  });
}

function paginate(lines: PreparedLine[]): PreparedLine[][] {
  const pages: PreparedLine[][] = [];
  let start = 0;
  while (start < lines.length) {
    let bottom = TABLE_TOP;
    let end = start;
    while (end < lines.length && bottom - lines[end].height >= REGULAR_ROW_BOTTOM) {
      bottom -= lines[end].height;
      end++;
    }
    if (end === start) end = start + 1;
    if (end === lines.length && bottom < LAST_ROW_BOTTOM) {
      let lastStart = end;
      let lastHeight = 0;
      while (lastStart > start && lastHeight + lines[lastStart - 1].height <= TABLE_TOP - LAST_ROW_BOTTOM) {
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

function heading(
  company: CompanyDocumentIdentity,
  title: string,
  status: string,
  reference: string,
  issuedDate: string,
  logo?: PdfImage,
): string[] {
  const result = [
    rect(0, 714, PAGE_WIDTH, 128, COLORS.header),
    rect(0, 710, PAGE_WIDTH, 4, COLORS.accent),
    rect(32, 748, 84, 62, COLORS.white),
  ];
  if (logo) {
    const scale = Math.min(78 / logo.width, 58 / logo.height);
    const width = Number((logo.width * scale).toFixed(3));
    const height = Number((logo.height * scale).toFixed(3));
    result.push(
      'q ' +
        width +
        ' 0 0 ' +
        height +
        ' ' +
        (32 + (84 - width) / 2).toFixed(3) +
        ' ' +
        (748 + (62 - height) / 2).toFixed(3) +
        ' cm /Logo Do Q',
    );
  } else {
    result.push(label(initials(company.tradeName || company.legalName), 66, 774, 14, COLORS.accent, true));
  }
  const name = company.tradeName || company.legalName || 'Entreprise';
  const nameLines = wrap(name, 39).slice(0, 2);
  nameLines.forEach((line, index) => result.push(label(line, 130, 797 - index * 13, 12, COLORS.white, true)));
  const contacts = [
    company.tradeName && company.tradeName !== company.legalName ? company.legalName : '',
    company.address,
    [company.phone, company.email].filter(Boolean).join(' · '),
    [
      company.taxId ? 'NINEA ' + company.taxId : '',
      company.registrationNumber ? 'RCCM ' + company.registrationNumber : '',
    ]
      .filter(Boolean)
      .join(' · '),
  ].filter(Boolean);
  contacts.forEach((line, index) =>
    result.push(label(wrap(line, 52)[0], 130, 771 - index * 10, 7.2, '0.81 0.91 0.85')),
  );
  result.push(rect(423, 786, 136, 23, COLORS.mint));
  result.push(label(title, 433, 794, title.length > 20 ? 8 : 9, COLORS.ink, true));
  result.push(label(wrap(reference, 24)[0], 423, 765, 10, COLORS.white, true));
  result.push(label('DATE : ' + issuedDate, 423, 747, 7, '0.81 0.91 0.85'));
  result.push(label(wrap('STATUT : ' + status, 34)[0], 423, 731, 7, '0.81 0.91 0.85'));
  return result;
}

function information(document: CommercialDocument): string[] {
  const black = '0 0 0';
  const result = [rect(36, 604, 523, 86, COLORS.pale), label('CLIENT', 47, 675, 8, black, true)];
  result.push(label(wrap(document.customer.name, 64)[0], 47, 657, 10, black, true));
  if (document.customer.phone)
    result.push(right('Téléphone : ' + document.customer.phone, 547, 657, 8, black));

  const addressLines = document.customer.address
    ? wrap('Adresse : ' + document.customer.address, 72).slice(0, 2)
    : [];
  const emailLines = document.customer.email
    ? wrap('E-mail : ' + document.customer.email, 43).slice(0, 2)
    : [];
  const contactLineCount = Math.max(addressLines.length, emailLines.length);
  for (let index = 0; index < contactLineCount; index++) {
    const y = 640 - index * 10;
    if (addressLines[index]) result.push(label(addressLines[index], 47, y, 8, black));
    if (emailLines[index]) result.push(right(emailLines[index], 547, y, 8, black));
  }
  if (document.customer.taxId) result.push(label('NINEA ' + document.customer.taxId, 47, 614, 8, black));
  if (document.expiresAt)
    result.push(
      right(
        'Validité : ' + formatPdfDate(document.expiresAt, document.company?.timeZone),
        547,
        614,
        8,
        black,
      ),
    );
  result.push(rect(36, 579, 523, 26, COLORS.table));
  result.push(label('DÉSIGNATION', 47, 588, 7.4, COLORS.white, true));
  result.push(label('QTÉ', 327, 588, 7.4, COLORS.white, true));
  result.push(label('P.U. HT', 388, 588, 7.4, COLORS.white, true));
  result.push(label('MONTANT TTC', 474, 588, 7.4, COLORS.white, true));
  return result;
}

function drawRows(rows: PreparedLine[]): { commands: string[]; bottom: number } {
  const commands: string[] = [];
  let top = TABLE_TOP;
  rows.forEach((item, index) => {
    const bottom = top - item.height;
    if (index % 2 === 1) commands.push(rect(36, bottom, 523, item.height, COLORS.pale));
    commands.push(rule(36, bottom, 559, COLORS.line));
    let y = top - 14;
    item.name.forEach((line) => {
      commands.push(label(line, 47, y, 8, COLORS.ink, true));
      y -= 9;
    });
    item.detail.forEach((line) => {
      commands.push(label(line, 47, y, 6.7, COLORS.muted));
      y -= 8;
    });
    commands.push(label(numberFr(item.row.quantity), 327, top - 19, 7.8));
    commands.push(right(numberFr(item.row.unitPrice), 460, top - 19, 7.8));
    commands.push(right(numberFr(item.row.total), 553, top - 19, 7.8, COLORS.ink, true));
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
): string[] {
  const result: string[] = [];
  const totalBottom = Math.min(rowBottom - 94, 345);
  if (document.totalHt !== undefined)
    result.push(
      right('Total HT  ' + numberFr(document.totalHt) + ' FCFA', 550, totalBottom + 81, 8, COLORS.muted),
    );
  if (document.totalTax !== undefined)
    result.push(
      right('Taxes  ' + numberFr(document.totalTax) + ' FCFA', 550, totalBottom + 66, 8, COLORS.muted),
    );
  result.push(rect(36, totalBottom, 523, 52, COLORS.mint));
  result.push(rect(36, totalBottom, 4, 52, COLORS.accent));
  result.push(
    label('TOTAL TTC : ' + numberFr(document.totalTtc) + ' FCFA', 49, totalBottom + 22, 13, COLORS.ink, true),
  );
  if (company.bankName || company.bankAccount) {
    result.push(label('RÈGLEMENT', 36, totalBottom - 18, 7, COLORS.muted, true));
    result.push(
      label(
        wrap([company.bankName, company.bankAccount].filter(Boolean).join(' · '), 105)[0],
        105,
        totalBottom - 18,
        8,
        COLORS.ink,
      ),
    );
  }
  result.push(rect(36, 112, 523, 94, COLORS.pale));
  result.push(stroke(36, 112, 523, 94, COLORS.line));
  result.push(label("CACHET ET SIGNATURE DE L'ENTREPRISE", 47, 188, 9, COLORS.muted, true));
  if (stamp) {
    const scale = Math.min(190 / stamp.width, 64 / stamp.height);
    const width = Number((stamp.width * scale).toFixed(3));
    const height = Number((stamp.height * scale).toFixed(3));
    result.push(
      'q ' + width + ' 0 0 ' + height + ' 52 ' + (120 + (64 - height) / 2).toFixed(3) + ' cm /Stamp Do Q',
    );
  }
  if (signature) {
    const scale = Math.min(190 / signature.width, 70 / signature.height);
    const width = Number((signature.width * scale).toFixed(3));
    const height = Number((signature.height * scale).toFixed(3));
    result.push(
      'q ' +
        width +
        ' 0 0 ' +
        height +
        ' 330 ' +
        (118 + (70 - height) / 2).toFixed(3) +
        ' cm /Signature Do Q',
    );
  }
  if (!stamp && !signature) result.push(rule(47, 130, 547, COLORS.line));
  return result;
}

function footer(company: CompanyDocumentIdentity, reference: string, page: number, count: number): string[] {
  const result = [rule(36, 101, 559, COLORS.line)];
  wrap(company.documentFooter, 105)
    .slice(0, 5)
    .forEach((line, index) => result.push(label(line, 36, 88 - index * 9, 6.8, COLORS.muted)));
  result.push(label(wrap(company.legalName || company.tradeName, 70)[0], 36, 27, 7, COLORS.muted));
  result.push(right(reference + ' · Page ' + page + ' / ' + count, 559, 27, 7, COLORS.muted));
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
  const pages = paginate(prepareLines(document));
  const issuedDate = formatPdfDate(document.issuedAt, company.timeZone);
  const contents = pages.map((rows, index) => {
    const last = index === pages.length - 1;
    const drawn = drawRows(rows);
    return (
      [
        ...heading(company, title, status, document.number, issuedDate, logo),
        ...information(document),
        ...drawn.commands,
        ...(last
          ? finalSection(document, company, drawn.bottom, stamp, signature)
          : [label('Suite du document à la page suivante', 36, 58, 7.5, COLORS.muted)]),
        ...(last
          ? footer(company, document.number, index + 1, pages.length)
          : [
              rule(36, 45, 559, COLORS.line),
              label(company.legalName || company.tradeName, 36, 27, 7, COLORS.muted),
              right(
                document.number + ' · Page ' + (index + 1) + ' / ' + pages.length,
                559,
                27,
                7,
                COLORS.muted,
              ),
            ]),
      ].join('\n') + '\n'
    );
  });
  return renderPdfPages(contents, logo, stamp, signature);
}
