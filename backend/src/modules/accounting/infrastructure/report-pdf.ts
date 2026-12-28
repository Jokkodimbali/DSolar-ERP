import { preparePdfImage } from '../../../shared/pdf-image';
import { drawPdfImage, PDF_LOGO_RADIUS, roundedPdfRect } from '../../../shared/pdf-drawing';
import { fitText, textWidth, wrapText } from '../../../shared/pdf-text-width';
import { clean, MUTED, NAVY, PALE, pdfHex, TEAL, type ReportCompany } from './report-format';

interface PdfPage {
  commands: string[];
}

export interface PdfColumn {
  title: string;
  width: number;
  align?: 'right';
}

/** Document A4 paginé à l'en-tête de l'entreprise : titres, textes et tableaux. */
export function createPdfReport(company: ReportCompany, heading: string, subtitle: string) {
  const logo = company.logo ? preparePdfImage(company.logo.data, company.logo.mimeType) : null;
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
      const logoBox = { x: 34, y: 758, width: 155, height: 68, radius: PDF_LOGO_RADIUS };
      page.commands.push(roundedPdfRect(logoBox, '1 1 1'));
      page.commands.push(drawPdfImage('Logo', logo, { area: logoBox, clip: logoBox }));
    }
    const companyTextX = logo ? 205 : 34;
    text(company.name, companyTextX, 808, 15, true, 'FFFFFF');
    if (company.legalName !== company.name) text(company.legalName, companyTextX, 787, 10, false, 'DCE9E7');
    text(heading, companyTextX, 767, 12, true, 'FFFFFF');
    text(subtitle, companyTextX, 750, 8, false, 'DCE9E7');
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
  const table = (columns: PdfColumn[], rows: string[][]) => {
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
        const room = column.width - 8;
        // Un montant ne se tronque jamais : la police rétrécit si nécessaire.
        const size =
          column.align === 'right' ? Math.min(8, (8 * room) / Math.max(1, textWidth(value, 8))) : 8;
        const clipped = column.align === 'right' ? value : fitText(value, room, 8);
        const textX = column.align === 'right' ? cellX + column.width - 8 - textWidth(clipped, size) : cellX;
        text(clipped, Number(textX.toFixed(2)), y - 11, Number(size.toFixed(2)), false, NAVY);
        cellX += column.width;
      });
      y -= 18;
    });
    y -= 10;
  };

  startPage();

  return {
    section,
    table,
    /** Ligne de texte discrète sous la précédente. */
    note(value: string, size = 8, gap = 13) {
      const lines = wrapText(value, 519, size);
      lines.forEach((line, index) => {
        const height = index === lines.length - 1 ? gap : size + 3;
        ensure(height);
        text(line, 38, y, size, false, MUTED);
        y -= height;
      });
    },
    finish(note: string): Buffer {
      pages.forEach((item, index) => {
        item.commands.push(`q 0.82 0.87 0.86 RG 34 49 m 561 49 l S Q`);
        const footer = company.footer ? `${company.footer}  ·  ` : '';
        item.commands.push(`BT /F1 8 Tf 0.38 0.45 0.48 rg 34 34 Td <${pdfHex(`${footer}${note}`)}> Tj ET`);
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
    },
  };
}
