import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { preparePdfImage } from '../../../shared/pdf-image';
import { drawPdfImage, PDF_LOGO_RADIUS, roundedPdfRect } from '../../../shared/pdf-drawing';
import { createXlsxZip, type XlsxZipEntry } from '../../../shared/xlsx-zip';
import type { InventoryCountExportData } from '../application/stock-count.port';
import { fitText, textWidth } from '../../../shared/pdf-text-width';
import { plural, unitLabel } from '../../../shared/french-units';

const INK = '17343C';
const ROSE = 'C91850';
const PALE = 'FCE9EF';
const MUTED = '60747A';
const APPLICATION_LOGO = {
  data: readFileSync(join(__dirname, '../../sales/infrastructure/assets/d-solar-and-agri.png')),
  mimeType: 'image/png',
};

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
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function pdfHex(value: string): string {
  return Array.from(clean(value), (char) => char.charCodeAt(0).toString(16).padStart(2, '0')).join('');
}

function localDate(value: Date | null, timeZone: string): string {
  if (!value) return '—';
  return new Intl.DateTimeFormat('fr-SN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone,
  }).format(value);
}

function localQuantity(value: string | null): string {
  if (value === null) return '—';
  const [whole, fraction = ''] = value.split('.');
  const trimmed = fraction.replace(/0+$/, '');
  return `${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ' ')}${trimmed ? `,${trimmed}` : ''}`;
}

function localMoney(value: string | null): string {
  if (value === null) return 'Non valorisé';
  const [whole, fraction = '00'] = value.split('.');
  return `${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ' ')}${fraction ? `,${fraction}` : ''}`;
}

function costSource(value: string | null): string {
  return (
    {
      PERIOD_CMP: 'Coût moyen de la période',
      CURRENT_CMP: 'Coût moyen actualisé',
      OPENING_IMPORT: 'Import initial',
    }[value ?? ''] ?? 'Non valorisé'
  );
}

function status(value: string): string {
  return { DRAFT: 'En cours', VALIDATED: 'Validé', CANCELLED: 'Annulé' }[value] ?? value;
}

function sessionStatus(data: InventoryCountExportData): string {
  const validated = data.session.validatedAt
    ? ` · Validé le ${localDate(data.session.validatedAt, data.company.timeZone)}`
    : '';
  return `${status(data.session.status)} · Ouvert le ${localDate(data.session.startedAt, data.company.timeZone)}${validated}`;
}

function documentLogo(data: InventoryCountExportData) {
  const configuredLogo = data.company.logo;
  if (!configuredLogo || !['image/png', 'image/jpeg'].includes(configuredLogo.mimeType))
    return APPLICATION_LOGO;
  try {
    preparePdfImage(Buffer.from(configuredLogo.data), configuredLogo.mimeType);
    return configuredLogo;
  } catch {
    return APPLICATION_LOGO;
  }
}

export class InventoryCountExportRenderer {
  pdf(data: InventoryCountExportData): Buffer {
    const logoAsset = documentLogo(data);
    const logo = preparePdfImage(Buffer.from(logoAsset.data), logoAsset.mimeType);
    const pages: { commands: string[] }[] = [];
    let page = { commands: [] as string[] };
    let y = 0;
    const text = (value: string, x: number, top: number, size: number, bold = false, color = INK) => {
      const line = clean(value).slice(0, 220);
      page.commands.push(
        `q ${parseInt(color.slice(0, 2), 16) / 255} ${parseInt(color.slice(2, 4), 16) / 255} ${parseInt(color.slice(4, 6), 16) / 255} rg BT /${bold ? 'F2' : 'F1'} ${size} Tf ${x} ${top} Td <${pdfHex(line)}> Tj ET Q`,
      );
    };
    const box = (x: number, bottom: number, width: number, height: number, color: string) => {
      page.commands.push(
        `q ${parseInt(color.slice(0, 2), 16) / 255} ${parseInt(color.slice(2, 4), 16) / 255} ${parseInt(color.slice(4, 6), 16) / 255} rg ${x} ${bottom} ${width} ${height} re f Q`,
      );
    };
    const startPage = (first: boolean) => {
      page = { commands: [] };
      pages.push(page);
      page.commands.push(`q 0.09 0.20 0.24 rg 0 515 842 80 re f Q`);
      if (logo) {
        const logoBox = { x: 18, y: 522, width: 155, height: 64, radius: PDF_LOGO_RADIUS };
        page.commands.push(roundedPdfRect(logoBox, '1 1 1'));
        page.commands.push(
          drawPdfImage('Logo', logo, {
            area: { x: 28, y: 526, width: 140, height: 58 },
            clip: logoBox,
            alignment: 'bottom-left',
          }),
        );
      }
      const brandX = logo ? 190 : 30;
      text(data.company.name || 'DSolar ERP', brandX, 570, 15, true, 'FFFFFF');
      if (data.company.legalName !== data.company.name)
        text(data.company.legalName || 'Gestion intégrée des stocks', brandX, 550, 9, false, 'DCE9E7');
      text('ÉTAT D’INVENTAIRE PHYSIQUE', 580, 570, 12, true, 'FFFFFF');
      text(`Référence ${data.session.id.slice(0, 8).toUpperCase()}`, 580, 550, 8, false, 'DCE9E7');
      y = 496;
      if (first) {
        text(`${data.session.storeName}  ·  ${sessionStatus(data)}`, 28, y, 8, true, MUTED);
        const cards = [
          ['ARTICLES COMPTÉS', `${data.totals.countedLines} / ${data.totals.totalLines}`],
          ['VALEUR THÉORIQUE (FCFA)', localMoney(data.totals.expectedValue)],
          ['VALEUR COMPTÉE (FCFA)', localMoney(data.totals.countedValue)],
        ];
        cards.forEach(([label, value], index) => {
          const x = 28 + index * 263;
          box(x, 432, 250, 42, index === 2 ? PALE : 'F3F7F6');
          box(x, 432, 3, 42, index === 2 ? ROSE : INK);
          text(label, x + 12, 460, 7, true, MUTED);
          text(value, x + 12, 442, 11, true, INK);
        });
        if (data.totals.unpricedLines) {
          text(
            `Attention : ${data.totals.unpricedLines} ${plural(data.totals.unpricedLines, 'article sans coût moyen pondéré n’est pas valorisé', 'articles sans coût moyen pondéré ne sont pas valorisés')}.`,
            28,
            417,
            7,
            true,
            ROSE,
          );
          y = 398;
        } else {
          y = 412;
        }
      }
    };

    const columns = [
      { title: 'RÉFÉRENCE', width: 58 },
      { title: 'PRODUIT', width: 112 },
      { title: 'UNITÉ', width: 30 },
      { title: 'ATTENDU', width: 40, right: true },
      { title: 'COMPTÉ', width: 40, right: true },
      { title: 'ÉCART', width: 36, right: true },
      { title: 'COÛT MOYEN FCFA', width: 64, right: true },
      { title: 'SOURCE', width: 90 },
      { title: 'DATE DU COÛT', width: 50 },
      { title: 'VAL. THÉOR. FCFA', width: 72, right: true },
      { title: 'VAL. COMPTÉE FCFA', width: 76, right: true },
      { title: 'JUSTIFICATION', width: 116 },
    ];
    const drawHeader = () => {
      const width = columns.reduce((sum, column) => sum + column.width, 0);
      box(39, y - 19, width, 20, INK);
      let x = 42;
      columns.forEach((column) => {
        text(column.title, x, y - 13, 6.2, true, 'FFFFFF');
        x += column.width;
      });
      y -= 21;
    };
    const drawLine = (line: InventoryCountExportData['lines'][number], index: number) => {
      if (y - 17 < 51) {
        startPage(false);
        drawHeader();
      }
      const values = [
        line.sku,
        line.name,
        unitLabel(line.unit),
        localQuantity(line.expected),
        localQuantity(line.counted),
        localQuantity(line.difference),
        line.unitCost === null ? '—' : localMoney(line.unitCost.replace(/(\.\d\d\d*?)0+$/, '$1')),
        costSource(line.costSource),
        localDate(line.costEffectiveAt, data.company.timeZone),
        localMoney(line.expectedValue),
        line.counted === null ? '—' : localMoney(line.countedValue),
        line.reason || '—',
      ];
      const width = columns.reduce((sum, column) => sum + column.width, 0);
      if (index % 2 === 0) box(39, y - 16, width, 17, 'F5F8F7');
      let x = 42;
      columns.forEach((column, cellIndex) => {
        const value = values[cellIndex] ?? '';
        const clipped = fitText(value, column.width - 4, 6.5);
        const textX = column.right ? x + column.width - 4 - textWidth(clipped, 6.5) : x;
        text(clipped, textX, y - 11, 6.5, false, INK);
        x += column.width;
      });
      y -= 17;
    };

    startPage(true);
    drawHeader();
    data.lines.forEach(drawLine);
    if (!data.lines.length) {
      box(
        39,
        y - 24,
        columns.reduce((sum, column) => sum + column.width, 0),
        24,
        'F5F8F7',
      );
      text('Aucun article enregistré dans cet inventaire.', 48, y - 15, 8, false, MUTED);
      y -= 25;
    }

    pages.forEach((item, index) => {
      item.commands.push(`q 0.86 0.89 0.88 RG 28 38 m 814 38 l S Q`);
      const companyFooter = data.company.footer.trim();
      const generatedNote = /document généré automatiquement/i.test(companyFooter)
        ? ''
        : 'Document généré automatiquement par DSolar ERP.';
      const footer = [companyFooter, generatedNote].filter(Boolean).join(' · ');
      item.commands.push(`BT /F1 7 Tf 0.38 0.45 0.48 rg 28 25 Td <${pdfHex(footer)}> Tj ET`);
      item.commands.push(
        `BT /F2 7 Tf 0.09 0.20 0.24 rg 755 25 Td <${pdfHex(`Page ${index + 1} / ${pages.length}`)}> Tj ET`,
      );
    });

    const objects = [
      '<< /Type /Catalog /Pages 2 0 R >>',
      `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, index) => `${5 + index * 2} 0 R`).join(' ')}] >>`,
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
    ];
    const imageId = 5 + pages.length * 2;
    pages.forEach((item, index) => {
      const content = item.commands.join('\n') + '\n';
      const imageResource = logo ? ` /XObject << /Logo ${imageId} 0 R >>` : '';
      objects.push(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 842 595] /Resources << /Font << /F1 3 0 R /F2 4 0 R >>${imageResource} >> /Contents ${6 + index * 2} 0 R >>`,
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

  xlsx(data: InventoryCountExportData): Buffer {
    const logo = documentLogo(data);
    const logoDimensions = preparePdfImage(Buffer.from(logo.data), logo.mimeType);
    const embedLogo = logo;
    const extension = embedLogo?.mimeType === 'image/jpeg' ? 'jpeg' : 'png';
    const scale = logoDimensions ? Math.min(132 / logoDimensions.width, 56 / logoDimensions.height) : 0;
    const logoCx = logoDimensions ? Math.round(logoDimensions.width * scale * 9525) : 0;
    const logoCy = logoDimensions ? Math.round(logoDimensions.height * scale * 9525) : 0;
    const widths = (values: number[]) =>
      `<cols>${values.map((width, index) => `<col min="${index + 1}" max="${index + 1}" width="${width}" customWidth="1"/>`).join('')}</cols>`;
    const columnName = (index: number) => {
      let value = index + 1;
      let label = '';
      while (value) {
        const digit = (value - 1) % 26;
        label = String.fromCharCode(65 + digit) + label;
        value = Math.floor((value - 1) / 26);
      }
      return label;
    };
    const ref = (column: number, row: number) => `${columnName(column)}${row}`;
    type Cell = { value: string; style?: number; numeric?: boolean };
    type Row = Cell[];
    const textRow = (...values: string[]): Row => values.map((value) => ({ value }));
    const numeric = (value: string | null, style = 5): Cell =>
      value !== null && /^-?\d+(?:\.\d+)?$/.test(value)
        ? { value, numeric: true, style }
        : { value: value ?? '—' };
    const styled = (values: string[], style: number): Row => values.map((value) => ({ value, style }));
    const tableRows = (
      rows: Row[],
      columnWidths: number[],
      options: {
        freeze?: number;
        filter?: string;
        drawing?: boolean;
        merges?: string[];
      } = {},
    ) => {
      const lastCell = ref(columnWidths.length - 1, rows.length);
      const xmlRows = rows
        .map((row, rowIndex) => {
          const rowNumber = rowIndex + 1;
          const height = rowNumber === 1 ? ' ht="32" customHeight="1"' : '';
          return `<row r="${rowNumber}"${height}>${row
            .map((cell, columnIndex) => {
              const reference = ref(columnIndex, rowNumber);
              return cell.numeric
                ? `<c r="${reference}" s="${cell.style ?? 5}" t="n"><v>${cell.value}</v></c>`
                : `<c r="${reference}" s="${cell.style ?? 0}" t="inlineStr"><is><t xml:space="preserve">${xml(cell.value)}</t></is></c>`;
            })
            .join('')}</row>`;
        })
        .join('');
      const merges = options.merges?.length
        ? `<mergeCells count="${options.merges.length}">${options.merges.map((range) => `<mergeCell ref="${range}"/>`).join('')}</mergeCells>`
        : '';
      return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><dimension ref="A1:${lastCell}"/><sheetViews><sheetView workbookViewId="0">${options.freeze ? `<pane ySplit="${options.freeze}" topLeftCell="A${options.freeze + 1}" activePane="bottomLeft" state="frozen"/>` : ''}</sheetView></sheetViews><sheetFormatPr defaultRowHeight="20"/>${widths(columnWidths)}<sheetData>${xmlRows}</sheetData>${options.filter ? `<autoFilter ref="${options.filter}"/>` : ''}${merges}<pageMargins left="0.3" right="0.3" top="0.5" bottom="0.5" header="0.2" footer="0.2"/><pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/>${options.drawing ? '<drawing r:id="rId1"/>' : ''}</worksheet>`;
    };

    const sessionLabel = `Inventaire ${data.session.id.slice(0, 8).toUpperCase()} · ${data.session.storeName}`;
    const contact = [data.company.address, data.company.phone, data.company.email, data.company.website]
      .filter(Boolean)
      .join(' · ');
    const summary: Row[] = [
      [{ value: '' }, { value: '' }, ...styled([data.company.name || 'DSolar ERP'], 1), { value: '' }],
      [{ value: '' }, { value: '' }, ...styled(['ÉTAT D’INVENTAIRE PHYSIQUE'], 2), { value: '' }],
      [{ value: '' }, { value: '' }, { value: sessionLabel, style: 2 }, { value: '' }],
      [{ value: '' }, { value: '' }, { value: sessionStatus(data) }, { value: '' }],
      [{ value: '' }, { value: '' }, { value: data.company.legalName }, { value: '' }],
      [{ value: '' }, { value: '' }, { value: contact }, { value: '' }],
      [],
      styled(['SYNTHÈSE DE VALORISATION', '', '', ''], 2),
      styled(['INDICATEUR', '', '', 'VALEUR'], 3),
      [
        { value: 'Articles au périmètre' },
        { value: '' },
        { value: '' },
        numeric(String(data.totals.totalLines), 7),
      ],
      [
        { value: 'Articles comptés' },
        { value: '' },
        { value: '' },
        numeric(String(data.totals.countedLines), 7),
      ],
      [
        { value: 'Articles non valorisés' },
        { value: '' },
        { value: '' },
        numeric(String(data.totals.unpricedLines), 6),
      ],
      [
        { value: 'Valeur théorique (FCFA)' },
        { value: '' },
        { value: '' },
        numeric(data.totals.expectedValue, 5),
      ],
      [
        { value: 'Valeur comptée enregistrée (FCFA)' },
        { value: '' },
        { value: '' },
        numeric(data.totals.countedValue, 5),
      ],
      [{ value: '' }, { value: '' }, { value: data.company.footer }, { value: '' }],
    ];
    const detailHeader = [
      'Référence',
      'Désignation',
      'Unité',
      'Stock théorique',
      'Quantité comptée',
      'Écart',
      'Coût moyen unitaire',
      'Origine du coût',
      'Date du coût',
      'Valeur théorique (FCFA)',
      'Valeur comptée (FCFA)',
      'Justification',
    ];
    const details: Row[] = [
      styled([data.company.name || 'DSolar ERP'], 1),
      styled(['DÉTAIL COMPLET DE L’INVENTAIRE'], 2),
      textRow(sessionLabel),
      textRow(sessionStatus(data)),
      [],
      styled(detailHeader, 3),
      ...data.lines.map((line, index) => {
        const rowStyle = index % 2 === 0 ? 4 : 0;
        return [
          { value: line.sku, style: rowStyle },
          { value: line.name, style: rowStyle },
          { value: unitLabel(line.unit), style: rowStyle },
          numeric(line.expected, 7),
          numeric(line.counted, 7),
          numeric(line.difference, 7),
          numeric(line.unitCost, 8),
          { value: costSource(line.costSource), style: rowStyle },
          { value: localDate(line.costEffectiveAt, data.company.timeZone), style: rowStyle },
          numeric(line.expectedValue, 5),
          numeric(line.countedValue, 5),
          { value: line.reason || '—', style: rowStyle },
        ];
      }),
    ];
    const sheet1 = tableRows(summary, [18, 4, 38, 20], {
      drawing: !!embedLogo,
      merges: ['C1:D1', 'C2:D2', 'C3:D3', 'C4:D4', 'C5:D5', 'C6:D6', 'A8:D8', 'A9:C9', 'C15:D15'],
    });
    const sheet2 = tableRows(details, [18, 34, 11, 17, 17, 14, 17, 20, 16, 22, 22, 40], {
      freeze: 6,
      filter: `A6:L${Math.max(details.length, 6)}`,
      merges: ['A1:L1', 'A2:L2', 'A3:L3', 'A4:L4'],
    });

    const entries: XlsxZipEntry[] = [
      {
        name: '[Content_Types].xml',
        data: Buffer.from(
          `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${embedLogo ? `<Default Extension="${extension}" ContentType="${embedLogo.mimeType}"/>` : ''}<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>${embedLogo ? '<Override PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>' : ''}</Types>`,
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
          '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Synthèse" sheetId="1" r:id="rId1"/><sheet name="Détail de l’inventaire" sheetId="2" r:id="rId2"/></sheets><calcPr calcId="191029"/></workbook>',
        ),
      },
      {
        name: 'xl/_rels/workbook.xml.rels',
        data: Buffer.from(
          '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>',
        ),
      },
      {
        name: 'xl/styles.xml',
        data: Buffer.from(
          '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="3"><numFmt numFmtId="164" formatCode="#,##0.00 &quot;FCFA&quot;;[Red]-#,##0.00 &quot;FCFA&quot;"/><numFmt numFmtId="165" formatCode="#,##0"/><numFmt numFmtId="166" formatCode="#,##0.00"/></numFmts><fonts count="4"><font><sz val="10"/><name val="Aptos"/><color rgb="FF17343C"/></font><font><b/><sz val="18"/><name val="Aptos Display"/><color rgb="FFFFFFFF"/></font><font><b/><sz val="11"/><name val="Aptos"/><color rgb="FFC91850"/></font><font><b/><sz val="10"/><name val="Aptos"/><color rgb="FFFFFFFF"/></font></fonts><fills count="5"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF17343C"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFCE9EF"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF3F7F6"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE9F0EF"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="2"><border><left/><right/><top/><bottom/></border><border><bottom style="thin"><color rgb="FFDCE5E3"/></bottom><left/><right/><top/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="9"><xf numFmtId="0" fontId="0" fillId="0" borderId="1"/><xf numFmtId="0" fontId="1" fillId="1" borderId="0" applyAlignment="1"><alignment vertical="center"/></xf><xf numFmtId="0" fontId="2" fillId="2" borderId="0" applyAlignment="1"><alignment vertical="center"/></xf><xf numFmtId="0" fontId="3" fillId="1" borderId="0" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf><xf numFmtId="0" fontId="0" fillId="3" borderId="1" applyFill="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="1" applyNumberFormat="1"><alignment horizontal="right"/></xf><xf numFmtId="165" fontId="2" fillId="2" borderId="1" applyFill="1" applyNumberFormat="1"><alignment horizontal="right"/></xf><xf numFmtId="165" fontId="0" fillId="0" borderId="1" applyNumberFormat="1"><alignment horizontal="right"/></xf><xf numFmtId="166" fontId="0" fillId="0" borderId="1" applyNumberFormat="1"><alignment horizontal="right"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>',
        ),
      },
      { name: 'xl/worksheets/sheet1.xml', data: Buffer.from(sheet1) },
      { name: 'xl/worksheets/sheet2.xml', data: Buffer.from(sheet2) },
      ...(embedLogo && logoDimensions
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
                `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><xdr:oneCellAnchor><xdr:from><xdr:col>0</xdr:col><xdr:colOff>30000</xdr:colOff><xdr:row>0</xdr:row><xdr:rowOff>30000</xdr:rowOff></xdr:from><xdr:ext cx="${logoCx}" cy="${logoCy}"/><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="1" name="Logo de l’entreprise"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="rId1"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor></xdr:wsDr>`,
              ),
            },
            {
              name: 'xl/drawings/_rels/drawing1.xml.rels',
              data: Buffer.from(
                `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/logo.${extension}"/></Relationships>`,
              ),
            },
            { name: `xl/media/logo.${extension}`, data: Buffer.from(embedLogo.data) },
          ]
        : []),
    ];
    return createXlsxZip(entries);
  }
}
