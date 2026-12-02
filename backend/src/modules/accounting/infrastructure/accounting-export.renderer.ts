import { deflateRawSync } from 'node:zlib';
import { preparePdfImage } from '../../../shared/pdf-image';
import type { AccountingExportData } from '../application/accounting.port';

const NAVY = '17343C';
const TEAL = '147D72';
const PALE = 'EAF3F1';
const MUTED = '62747A';

function clean(value: string): string {
  return value
    .normalize('NFC')
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ')
    .replace(/[’‘]/g, "'")
    .replace(/[–—]/g, '-')
    .replace(/œ/g, 'oe')
    .replace(/Œ/g, 'OE')
    .replace(/[^\u0020-\u00ff]/g, '?');
}

function xml(value: string): string {
  return clean(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function pdfHex(value: string): string {
  return Array.from(clean(value), (char) => char.charCodeAt(0).toString(16).padStart(2, '0')).join('');
}

function date(value: Date, timeZone = 'Africa/Dakar'): string {
  return new Intl.DateTimeFormat('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone,
  }).format(value);
}

function companyContact(company: AccountingExportData['company']): string {
  return [company.address, company.phone, company.email, company.website].filter(Boolean).join(' · ');
}

function amount(value: string): string {
  const [whole, decimals = '00'] = value.split('.');
  return `${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ' ')}${decimals ? `,${decimals}` : ''} FCFA`;
}

function centsNumber(value: string): string {
  if (!/^-?\d+(?:\.\d{1,2})?$/.test(value)) return '0';
  const [whole, fraction = ''] = value.split('.');
  const digits = (fraction + '00').slice(0, 2);
  return `${whole}.${digits}`;
}

function sourceLabel(value: string | null): string {
  const labels: Record<string, string> = {
    INVOICE: 'Facture',
    CREDIT_NOTE: 'Avoir',
    CASH_TRANSFER: 'Transfert de caisse',
    PAYMENT: 'Règlement',
    PAYMENT_REVERSAL: 'Annulation de règlement',
    EXPENSE: 'Dépense',
    EXPENSE_REFUND: 'Remboursement de dépense',
    GOODS_RECEIPT: 'Réception fournisseur',
    SUPPLIER_RETURN: 'Retour fournisseur',
    CASH_MOVEMENT: 'Mouvement de caisse',
    CASH_VARIANCE: 'Écart de clôture de caisse',
    CASH_SESSION_OPENING: 'Variation du fond initial de caisse',
    STOCK_PERIODIC_VALUATION: 'Valorisation périodique du stock au CMP',
    STOCK_OPENING_VALUATION: 'Import initial du stock',
  };
  return value ? (labels[value] ?? value) : 'Correction / historique';
}

interface PdfPage {
  commands: string[];
}

export class AccountingExportRenderer {
  pdf(data: AccountingExportData): Buffer {
    const logo = data.company.logo
      ? preparePdfImage(data.company.logo.data, data.company.logo.mimeType)
      : null;
    const pages: PdfPage[] = [];
    let page: PdfPage;
    let y = 0;
    const text = (value: string, x: number, top: number, size: number, bold = false, color = NAVY) => {
      const line = clean(value).slice(0, 180);
      page.commands.push(
        `q ${parseInt(color.slice(0, 2), 16) / 255} ${parseInt(color.slice(2, 4), 16) / 255} ${parseInt(color.slice(4, 6), 16) / 255} rg BT /${bold ? 'F2' : 'F1'} ${size} Tf ${x} ${top} Td <${pdfHex(line)}> Tj ET Q`,
      );
    };
    const box = (x: number, bottom: number, width: number, height: number, color: string) => {
      page.commands.push(
        `q ${parseInt(color.slice(0, 2), 16) / 255} ${parseInt(color.slice(2, 4), 16) / 255} ${parseInt(color.slice(4, 6), 16) / 255} rg ${x} ${bottom} ${width} ${height} re f Q`,
      );
    };
    const startPage = () => {
      page = { commands: [] };
      pages.push(page);
      page.commands.push(`q 0.09 0.20 0.24 rg 0 742 595 100 re f Q`);
      if (logo) {
        const scale = Math.min(150 / logo.width, 68 / logo.height);
        page.commands.push(
          `q ${(logo.width * scale).toFixed(2)} 0 0 ${(logo.height * scale).toFixed(2)} 34 758 cm /Logo Do Q`,
        );
      }
      const companyTextX = logo ? 205 : 34;
      text(data.company.name, companyTextX, 808, 15, true, 'FFFFFF');
      text(data.company.legalName, companyTextX, 787, 10, false, 'DCE9E7');
      text('DOSSIER COMPTABLE', companyTextX, 767, 12, true, 'FFFFFF');
      text(
        `${data.period.name}  |  ${date(data.period.startsAt, data.company.timeZone)} - ${date(data.period.endsAt, data.company.timeZone)}`,
        companyTextX,
        750,
        8,
        false,
        'DCE9E7',
      );
      y = 714;
    };
    const ensure = (height: number) => {
      if (y - height < 62) startPage();
    };
    const section = (title: string) => {
      ensure(34);
      box(34, y - 22, 527, 24, PALE);
      box(34, y - 22, 4, 24, TEAL);
      text(title, 46, y - 15, 10, true);
      y -= 34;
    };
    const table = (columns: { title: string; width: number; align?: 'right' }[], rows: string[][]) => {
      const totalWidth = columns.reduce((sum, column) => sum + column.width, 0);
      const drawHeader = () => {
        ensure(26);
        box(34, y - 20, totalWidth, 21, NAVY);
        let x = 40;
        columns.forEach((column) => {
          text(column.title, x, y - 14, 8, true, 'FFFFFF');
          x += column.width;
        });
        y -= 22;
      };
      drawHeader();
      rows.forEach((row, index) => {
        if (y - 20 < 62) {
          startPage();
          drawHeader();
        }
        if (index % 2 === 0) box(34, y - 17, totalWidth, 18, 'F6F8F8');
        let cellX = 40;
        columns.forEach((column, cellIndex) => {
          const value = row[cellIndex] ?? '';
          const max = Math.max(5, Math.floor((column.width - 10) / 4.9));
          const clipped = value.length > max ? `${value.slice(0, max - 1)}…` : value;
          const textX = column.align === 'right' ? cellX + column.width - 8 - clipped.length * 4.5 : cellX;
          text(clipped, textX, y - 11, 8, false, NAVY);
          cellX += column.width;
        });
        y -= 18;
      });
      y -= 10;
    };

    startPage();
    text(
      `Émis le ${date(new Date(), data.company.timeZone)} · ${data.period.closedAt ? 'Période clôturée' : 'Période ouverte'}`,
      38,
      y,
      9,
      false,
      MUTED,
    );
    y -= 22;
    text(
      `${data.company.legalForm} · RCCM ${data.company.registrationNumber} · NINEA ${data.company.taxId}`,
      38,
      y,
      8,
      false,
      MUTED,
    );
    y -= 13;
    text(companyContact(data.company), 38, y, 8, false, MUTED);
    y -= 20;
    section('SYNTHÈSE FINANCIÈRE');
    const summaryRows = data.statements.complete
      ? [
          ['Produits', amount(data.statements.incomeStatement.revenue)],
          ['Charges', amount(data.statements.incomeStatement.expenses)],
          ['Résultat de la période', amount(data.statements.incomeStatement.result)],
          ['Total actif', amount(data.statements.balanceSheet.assets)],
          ['Total dettes', amount(data.statements.balanceSheet.liabilities)],
          ['Capitaux propres', amount(data.statements.balanceSheet.totalEquity)],
          ['Total passif', amount(data.statements.balanceSheet.totalLiabilitiesAndEquity)],
          ['Écart bilan', amount(data.statements.balanceSheet.difference)],
        ]
      : [['États financiers', 'Incomplets : des comptes doivent être classifiés']];
    table(
      [
        { title: 'INDICATEUR', width: 300 },
        { title: 'MONTANT / ÉTAT', width: 227 },
      ],
      summaryRows,
    );
    section('CONTRÔLES DE LA PÉRIODE');
    table(
      [
        { title: 'CONTRÔLE', width: 300 },
        { title: 'RÉSULTAT', width: 227 },
      ],
      [
        ['Balance débit / crédit', data.balance.balanced ? 'Équilibrée' : 'À vérifier'],
        ['Pièces métier en attente', data.statements.pendingSources],
        ['Écritures non validées', String(data.statements.unpostedEntries)],
        ['Périodes antérieures ouvertes', String(data.statements.priorOpenPeriods)],
        ['Éléments de stock sans valorisation CMP', data.statements.coverage.unvaluedStockItems],
        ['Écarts de clôture de caisse', data.statements.coverage.cashVarianceSessions],
        [
          'Solde non rapproché du compte 471000',
          data.statements.coverage.unreconciledSuspenseBalance + ' FCFA',
        ],
        ['Niveau de fiabilité', data.statements.provisional ? 'Provisoire' : 'Clôturé et contrôlé'],
      ],
    );
    if (!data.statements.complete) {
      section('COMPTES À CLASSIFIER');
      table(
        [
          { title: 'COMPTE', width: 95 },
          { title: 'INTITULÉ', width: 432 },
        ],
        data.statements.unclassified.map((row) => [row.code, row.name]),
      );
    }

    section('BALANCE GÉNÉRALE');
    table(
      [
        { title: 'COMPTE', width: 60 },
        { title: 'INTITULÉ', width: 207 },
        { title: 'DÉBIT', width: 85, align: 'right' },
        { title: 'CRÉDIT', width: 85, align: 'right' },
        { title: 'SOLDE', width: 90, align: 'right' },
      ],
      [
        ...data.balance.rows.map((row) => [
          row.code,
          row.name,
          amount(row.debit),
          amount(row.credit),
          amount(row.balance),
        ]),
        ['TOTAL', '', amount(data.balance.debit), amount(data.balance.credit), ''],
      ],
    );

    section('GRAND LIVRE · ÉCRITURES VALIDÉES');
    const ledgerRows = data.entries.flatMap((entry) =>
      entry.lines.map((line) => [
        date(entry.date, data.company.timeZone),
        entry.journalCode,
        line.accountCode,
        `${entry.description} · ${line.accountName}`,
        amount(line.debit),
        amount(line.credit),
      ]),
    );
    table(
      [
        { title: 'DATE', width: 58 },
        { title: 'JOURNAL', width: 58 },
        { title: 'COMPTE', width: 64 },
        { title: 'LIBELLÉ / COMPTE', width: 180 },
        { title: 'DÉBIT', width: 83, align: 'right' },
        { title: 'CRÉDIT', width: 84, align: 'right' },
      ],
      ledgerRows.length ? ledgerRows : [['', '', '', 'Aucune écriture validée', '', '']],
    );
    pages.forEach((item, index) => {
      item.commands.push(`q 0.82 0.87 0.86 RG 34 49 m 561 49 l S Q`);
      const footer = data.company.footer ? `${data.company.footer}  ·  ` : '';
      item.commands.push(
        `BT /F1 8 Tf 0.38 0.45 0.48 rg 34 34 Td <${pdfHex(`${footer}Document établi à partir des écritures validées.`)}> Tj ET`,
      );
      item.commands.push(
        `BT /F2 8 Tf 0.09 0.20 0.24 rg 510 34 Td <${pdfHex(`Page ${index + 1} / ${pages.length}`)}> Tj ET`,
      );
    });

    const objects = [
      '<< /Type /Catalog /Pages 2 0 R >>',
      `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${5 + i * 2} 0 R`).join(' ')}] >>`,
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
    ];
    const imageId = 5 + pages.length * 2;
    pages.forEach((item, index) => {
      const content = item.commands.join('\n') + '\n';
      const xObjectResources = logo ? ` /XObject << /Logo ${imageId} 0 R >>` : '';
      objects.push(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R >>${xObjectResources} >> /Contents ${6 + index * 2} 0 R >>`,
      );
      objects.push(`<< /Length ${content.length} >>\nstream\n${content}endstream`);
    });
    if (logo) {
      const imageObject = (bytes: Buffer, colors: number, filter: string, mask = '') => {
        const encoded = `${bytes.toString('hex')}>\n`;
        return `<< /Type /XObject /Subtype /Image /Width ${logo.width} /Height ${logo.height} /ColorSpace ${colors === 1 ? '/DeviceGray' : '/DeviceRGB'} /BitsPerComponent 8 /Filter [/ASCIIHexDecode /${filter}] ${mask} /Length ${encoded.length} >>\nstream\n${encoded}endstream`;
      };
      objects.push(
        imageObject(logo.data, logo.colors, logo.filter, logo.alpha ? `/SMask ${imageId + 1} 0 R` : ''),
      );
      if (logo.alpha) objects.push(imageObject(logo.alpha, 1, 'FlateDecode'));
    }

    let output = '%PDF-1.4\n';
    const offsets = [0];
    objects.forEach((object, index) => {
      offsets.push(Buffer.byteLength(output, 'ascii'));
      output += `${index + 1} 0 obj\n${object}\nendobj\n`;
    });
    const xref = Buffer.byteLength(output, 'ascii');
    output +=
      `xref\n0 ${offsets.length}\n0000000000 65535 f \n` +
      offsets
        .slice(1)
        .map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`)
        .join('') +
      `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    return Buffer.from(output, 'ascii');
  }

  xlsx(data: AccountingExportData): Buffer {
    const logo = data.company.logo;
    if (logo && !['image/png', 'image/jpeg'].includes(logo.mimeType)) {
      throw new Error('Le logo doit être au format PNG ou JPEG pour être intégré au classeur.');
    }
    const logoDimensions = logo ? preparePdfImage(logo.data, logo.mimeType) : null;
    const logoScale = logoDimensions ? Math.min(160 / logoDimensions.width, 80 / logoDimensions.height) : 0;
    const logoCx = logoDimensions ? Math.round(logoDimensions.width * logoScale * 9525) : 0;
    const logoCy = logoDimensions ? Math.round(logoDimensions.height * logoScale * 9525) : 0;
    const extension = logo?.mimeType === 'image/jpeg' ? 'jpeg' : 'png';
    const columns = (widths: number[]) =>
      `<cols>${widths.map((width, index) => `<col min="${index + 1}" max="${index + 1}" width="${width}" customWidth="1"/>`).join('')}</cols>`;
    const cellRef = (column: number, row: number): string => {
      let value = column + 1;
      let label = '';
      while (value) {
        const digit = (value - 1) % 26;
        label = String.fromCharCode(65 + digit) + label;
        value = Math.floor((value - 1) / 26);
      }
      return `${label}${row}`;
    };
    type Cell = { value: string; style?: number; numeric?: boolean };
    type Row = Cell[];
    const stringRow = (...values: string[]): Row => values.map((value) => ({ value }));
    const amountCell = (value: string): Cell => ({ value: centsNumber(value), style: 5, numeric: true });
    const headerRow = (...values: string[]): Row => values.map((value) => ({ value, style: 3 }));
    const sheetXml = (
      rows: Row[],
      widths: number[],
      options: { title: string; freeze?: number; drawing?: boolean; merges?: string[]; filter?: string },
    ) => {
      const xmlRows = rows
        .map((row, rowIndex) => {
          const rowNumber = rowIndex + 1;
          const height = rowNumber === 1 ? ' ht="30" customHeight="1"' : '';
          return `<row r="${rowNumber}"${height}>${row
            .map((cell, columnIndex) => {
              const reference = cellRef(columnIndex, rowNumber);
              if (cell.numeric)
                return `<c r="${reference}" s="${cell.style ?? 5}" t="n"><v>${cell.value}</v></c>`;
              return `<c r="${reference}" s="${cell.style ?? 0}" t="inlineStr"><is><t xml:space="preserve">${xml(cell.value)}</t></is></c>`;
            })
            .join('')}</row>`;
        })
        .join('');
      const merges = options.merges?.length
        ? `<mergeCells count="${options.merges.length}">${options.merges.map((range) => `<mergeCell ref="${range}"/>`).join('')}</mergeCells>`
        : '';
      return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheetViews><sheetView workbookViewId="0">${options.freeze ? `<pane ySplit="${options.freeze}" topLeftCell="A${options.freeze + 1}" activePane="bottomLeft" state="frozen"/>` : ''}</sheetView></sheetViews><sheetFormatPr defaultRowHeight="19"/>${columns(widths)}<sheetData>${xmlRows}</sheetData>${options.filter ? `<autoFilter ref="${options.filter}"/>` : ''}${merges}<pageMargins left="0.25" right="0.25" top="0.5" bottom="0.5" header="0.2" footer="0.2"/><pageSetup orientation="landscape" fitToWidth="1" fitToHeight="0"/>${options.drawing ? '<drawing r:id="rId1"/>' : ''}</worksheet>`;
    };

    const summary: Row[] = [
      stringRow('', '', data.company.name, '', '', '').map((cell, index) => ({
        ...cell,
        style: index >= 2 ? 1 : 0,
      })),
      stringRow('', '', 'DOSSIER COMPTABLE', '', '', '').map((cell, index) => ({
        ...cell,
        style: index >= 2 ? 2 : 0,
      })),
      stringRow(
        '',
        '',
        `${date(data.period.startsAt, data.company.timeZone)} au ${date(data.period.endsAt, data.company.timeZone)}`,
        '',
        '',
        '',
      ).map((cell, index) => ({ ...cell, style: index >= 2 ? 2 : 0 })),
      stringRow(
        '',
        '',
        `${data.company.legalForm} · RCCM ${data.company.registrationNumber} · NINEA ${data.company.taxId}`,
        '',
        '',
        '',
      ).map((cell, index) => ({ ...cell, style: index >= 2 ? 2 : 0 })),
      stringRow('', '', companyContact(data.company), '', '', '').map((cell, index) => ({
        ...cell,
        style: index >= 2 ? 2 : 0,
      })),
      stringRow('', '', `Généré le ${date(new Date(), data.company.timeZone)}`, '', '', ''),
      [],
      [
        { value: 'SYNTHÈSE FINANCIÈRE', style: 2 },
        { value: '', style: 2 },
        { value: '', style: 2 },
      ],
      headerRow('SECTION', 'INDICATEUR', 'VALEUR (FCFA)'),
    ];
    const summaryItems = data.statements.complete
      ? [
          ['Compte de résultat', 'Produits', amount(data.statements.incomeStatement.revenue)],
          ['Compte de résultat', 'Charges', amount(data.statements.incomeStatement.expenses)],
          ['Compte de résultat', 'Résultat', amount(data.statements.incomeStatement.result)],
          ['Bilan', 'Actif', amount(data.statements.balanceSheet.assets)],
          ['Bilan', 'Dettes', amount(data.statements.balanceSheet.liabilities)],
          ['Bilan', 'Capitaux propres', amount(data.statements.balanceSheet.totalEquity)],
          ['Bilan', 'Total passif', amount(data.statements.balanceSheet.totalLiabilitiesAndEquity)],
          ['Bilan', 'Écart', amount(data.statements.balanceSheet.difference)],
        ]
      : [['États financiers', 'État', 'Incomplets : comptes à classifier']];
    summaryItems.forEach((item, index) => {
      const row: Row = [
        { value: item[0], style: index % 2 ? 0 : 4 },
        { value: item[1], style: index % 2 ? 0 : 4 },
      ];
      const raw = data.statements.complete
        ? item[2]
            .replace(/ FCFA$/, '')
            .replace(/ /g, '')
            .replace(',', '.')
        : '';
      row.push(data.statements.complete ? amountCell(raw) : { value: item[2] });
      summary.push(row);
    });
    summary.push([], headerRow('CONTRÔLES', 'ÉTAT', 'VALEUR'));
    summary.push(
      stringRow('Balance', 'Débit / crédit', data.balance.balanced ? 'Équilibrée' : 'À vérifier'),
      stringRow('Automatisation', 'Pièces en attente', data.statements.pendingSources),
      stringRow('Intégrité', 'Écritures non validées', String(data.statements.unpostedEntries)),
      stringRow('Intégrité', 'Périodes antérieures ouvertes', String(data.statements.priorOpenPeriods)),
      stringRow(
        'Valorisation',
        'Éléments de stock sans valorisation CMP',
        data.statements.coverage.unvaluedStockItems,
      ),
      stringRow('Trésorerie', 'Écarts de clôture de caisse', data.statements.coverage.cashVarianceSessions),
      stringRow(
        'Intégrité',
        'Solde non rapproché du compte 471000',
        data.statements.coverage.unreconciledSuspenseBalance + ' FCFA',
      ),
      stringRow('Statut', 'États', data.statements.provisional ? 'Provisoires' : 'Clôturés et contrôlés'),
    );

    const balanceRows: Row[] = [
      [
        { value: data.company.name, style: 1 },
        { value: 'BALANCE GÉNÉRALE', style: 1 },
        { value: '', style: 1 },
        { value: '', style: 1 },
        { value: '', style: 1 },
      ],
      stringRow('', data.period.name, '', '', ''),
      stringRow(
        '',
        `${date(data.period.startsAt, data.company.timeZone)} au ${date(data.period.endsAt, data.company.timeZone)}`,
        '',
        '',
        '',
      ),
      [],
      headerRow('Compte', 'Intitulé', 'Débit (FCFA)', 'Crédit (FCFA)', 'Solde net (FCFA)'),
      ...data.balance.rows.map((row) => [
        { value: row.code },
        { value: row.name },
        amountCell(row.debit),
        amountCell(row.credit),
        amountCell(row.balance),
      ]),
      [
        { value: 'TOTAL', style: 6 },
        { value: '', style: 6 },
        { ...amountCell(data.balance.debit), style: 6 },
        { ...amountCell(data.balance.credit), style: 6 },
        { value: '', style: 6 },
      ],
    ];

    const journalRows: Row[] = [
      [
        { value: data.company.name, style: 1 },
        { value: 'GRAND LIVRE', style: 1 },
        { value: '', style: 1 },
        { value: '', style: 1 },
        { value: '', style: 1 },
        { value: '', style: 1 },
        { value: '', style: 1 },
        { value: '', style: 1 },
      ],
      stringRow('', data.period.name, '', '', '', '', '', ''),
      stringRow(
        '',
        `${date(data.period.startsAt, data.company.timeZone)} au ${date(data.period.endsAt, data.company.timeZone)}`,
        '',
        '',
        '',
        '',
        '',
        '',
      ),
      [],
      headerRow(
        'Date',
        'Journal',
        'Origine',
        'Libellé',
        'Compte',
        'Intitulé du compte',
        'Débit (FCFA)',
        'Crédit (FCFA)',
      ),
      ...data.entries.flatMap((entry) =>
        entry.lines.map((line) => [
          { value: date(entry.date, data.company.timeZone) },
          { value: `${entry.journalCode} · ${entry.journalName}` },
          { value: sourceLabel(entry.sourceType) },
          { value: entry.description },
          { value: line.accountCode },
          { value: line.accountName },
          amountCell(line.debit),
          amountCell(line.credit),
        ]),
      ),
    ];

    const zipEntries: { name: string; data: Buffer }[] = [
      {
        name: '[Content_Types].xml',
        data: Buffer.from(
          `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${logo ? `<Default Extension="${extension}" ContentType="${logo.mimeType}"/>` : ''}<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet3.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>${logo ? '<Override PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>' : ''}</Types>`,
        ),
      },
      {
        name: '_rels/.rels',
        data: Buffer.from(
          '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
        ),
      },
      {
        name: 'xl/workbook.xml',
        data: Buffer.from(
          '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Synthèse" sheetId="1" r:id="rId1"/><sheet name="Balance" sheetId="2" r:id="rId2"/><sheet name="Grand livre" sheetId="3" r:id="rId3"/></sheets><calcPr calcId="191029"/></workbook>',
        ),
      },
      {
        name: 'xl/_rels/workbook.xml.rels',
        data: Buffer.from(
          '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet3.xml"/><Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>',
        ),
      },
      {
        name: 'xl/styles.xml',
        data: Buffer.from(
          '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0.00;[Red]-#,##0.00"/></numFmts><fonts count="3"><font><sz val="10"/><name val="Aptos"/></font><font><b/><sz val="16"/><color rgb="FFFFFFFF"/><name val="Aptos Display"/></font><font><b/><sz val="11"/><color rgb="FF147D72"/><name val="Aptos"/></font></fonts><fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF17343C"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFEAF3F1"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF4F7F7"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><bottom style="thin"><color rgb="FFDCE5E3"/></bottom><left/><right/><top/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="7"><xf numFmtId="0" fontId="0" fillId="0" borderId="1"/><xf numFmtId="0" fontId="1" fillId="1" borderId="0" applyAlignment="1"><alignment vertical="center"/></xf><xf numFmtId="0" fontId="2" fillId="2" borderId="0" applyAlignment="1"><alignment vertical="center"/></xf><xf numFmtId="0" fontId="1" fillId="1" borderId="0" applyFont="1" applyFill="1"><alignment vertical="center"/></xf><xf numFmtId="0" fontId="0" fillId="3" borderId="1" applyFill="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="1" applyNumberFormat="1"><alignment horizontal="right"/></xf><xf numFmtId="164" fontId="0" fillId="2" borderId="1" applyFill="1" applyNumberFormat="1"><alignment horizontal="right"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>',
        ),
      },
      {
        name: 'xl/worksheets/sheet1.xml',
        data: Buffer.from(
          sheetXml(summary, [25, 26, 28, 18, 18, 18], {
            title: 'Synthèse',
            drawing: !!logo,
            merges: ['A1:B1', 'C1:F1', 'C2:F2', 'C3:F3', 'C4:F4', 'C5:F5', 'C6:F6'],
          }),
        ),
      },
      {
        name: 'xl/worksheets/sheet2.xml',
        data: Buffer.from(
          sheetXml(balanceRows, [18, 46, 20, 20, 22], {
            title: 'Balance',
            freeze: 5,
            filter: `A5:E${Math.max(5, data.balance.rows.length + 5)}`,
            merges: ['B1:E1', 'B2:E2', 'B3:E3'],
          }),
        ),
      },
      {
        name: 'xl/worksheets/sheet3.xml',
        data: Buffer.from(
          sheetXml(journalRows, [16, 24, 24, 42, 18, 34, 20, 20], {
            title: 'Grand livre',
            freeze: 5,
            filter: `A5:H${Math.max(5, journalRows.length)}`,
            merges: ['B1:H1', 'B2:H2', 'B3:H3'],
          }),
        ),
      },
      ...(logo
        ? [
            {
              name: 'xl/worksheets/_rels/sheet1.xml.rels',
              data: Buffer.from(
                '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing1.xml"/></Relationships>',
              ),
            },
            {
              name: 'xl/drawings/drawing1.xml',
              data: Buffer.from(
                `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><xdr:oneCellAnchor><xdr:from><xdr:col>0</xdr:col><xdr:colOff>50000</xdr:colOff><xdr:row>0</xdr:row><xdr:rowOff>50000</xdr:rowOff></xdr:from><xdr:ext cx="${logoCx}" cy="${logoCy}"/><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="1" name="Logo de l’entreprise"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="rId1"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor></xdr:wsDr>`,
              ),
            },
            {
              name: 'xl/drawings/_rels/drawing1.xml.rels',
              data: Buffer.from(
                `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/logo.${extension}"/></Relationships>`,
              ),
            },
            { name: `xl/media/logo.${extension}`, data: Buffer.from(logo.data) },
          ]
        : []),
    ];
    return zip(zipEntries);
  }
}

interface ZipEntry {
  name: string;
  data: Buffer;
}

const crcTable = Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  return value >>> 0;
});

function crc32(data: Buffer): number {
  let value = 0xffffffff;
  for (const byte of data) value = crcTable[(value ^ byte) & 255] ^ (value >>> 8);
  return (value ^ 0xffffffff) >>> 0;
}

function zip(entries: ZipEntry[]): Buffer {
  const local: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  const time = 0;
  const dosDate = (1 << 5) | 1;
  entries.forEach((entry) => {
    const name = Buffer.from(entry.name, 'utf8');
    const compressed = deflateRawSync(entry.data);
    const checksum = crc32(entry.data);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(20, 4);
    head.writeUInt16LE(0x0800, 6);
    head.writeUInt16LE(8, 8);
    head.writeUInt16LE(time, 10);
    head.writeUInt16LE(dosDate, 12);
    head.writeUInt32LE(checksum, 14);
    head.writeUInt32LE(compressed.length, 18);
    head.writeUInt32LE(entry.data.length, 22);
    head.writeUInt16LE(name.length, 26);
    head.writeUInt16LE(0, 28);
    local.push(head, name, compressed);

    const directory = Buffer.alloc(46);
    directory.writeUInt32LE(0x02014b50, 0);
    directory.writeUInt16LE(20, 4);
    directory.writeUInt16LE(20, 6);
    directory.writeUInt16LE(0x0800, 8);
    directory.writeUInt16LE(8, 10);
    directory.writeUInt16LE(time, 12);
    directory.writeUInt16LE(dosDate, 14);
    directory.writeUInt32LE(checksum, 16);
    directory.writeUInt32LE(compressed.length, 20);
    directory.writeUInt32LE(entry.data.length, 24);
    directory.writeUInt16LE(name.length, 28);
    directory.writeUInt16LE(0, 30);
    directory.writeUInt16LE(0, 32);
    directory.writeUInt16LE(0, 34);
    directory.writeUInt16LE(0, 36);
    directory.writeUInt32LE(0, 38);
    directory.writeUInt32LE(offset, 42);
    central.push(directory, name);
    offset += head.length + name.length + compressed.length;
  });
  const centralSize = central.reduce((sum, item) => sum + item.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);
  return Buffer.concat([...local, ...central, end]);
}
