// Avoir, bon de livraison et reçu : même en-tête et même police que la facture.
import { PdfImage } from '../../../shared/pdf-image';
import { wrapText } from '../../../shared/pdf-text-width';
import { CompanyDocumentIdentity } from '../application/sales-documents.port';
import { heading, label, right, rule } from './commercial-pdf';
import { renderPdfPages } from './text-pdf';

const SECTION = /^(CLIENT|DÉTAIL|TOTAL|MONTANT)/;
const ROWS_PER_PAGE = 40;

export function renderRecordPdf(
  company: CompanyDocumentIdentity,
  title: string,
  status: string,
  reference: string,
  issuedDate: string,
  rows: string[],
  logo?: PdfImage,
): string {
  const lines = rows.flatMap((row) =>
    row
      ? wrapText(row, 500, 10).map((text) => ({ text, bold: SECTION.test(row) }))
      : [{ text: '', bold: false }],
  );
  const pages: (typeof lines)[] = [];
  for (let i = 0; i < lines.length || i === 0; i += ROWS_PER_PAGE)
    pages.push(lines.slice(i, i + ROWS_PER_PAGE));
  const contents = pages.map(
    (page, index) =>
      [
        ...heading(company, title, status, reference, issuedDate, logo),
        ...page.map((line, row) =>
          label(line.text, 36, 682 - row * 15, line.bold ? 10 : 9.5, undefined, line.bold),
        ),
        rule(36, 45, 559, '0.83 0.89 0.85'),
        label(company.legalName || company.tradeName, 36, 27, 7),
        right(reference + ' · Page ' + (index + 1) + ' / ' + pages.length, 559, 27, 7),
      ].join('\n') + '\n',
  );
  return renderPdfPages(contents, logo);
}
