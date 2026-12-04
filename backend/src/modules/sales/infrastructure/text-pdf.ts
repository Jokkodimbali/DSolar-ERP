// Small static PDF 1.4 writer: base fonts, encoded text, no scripts or attachments.
import { PdfImage } from '../../../shared/pdf-image';

const WIDTH = 90;
const ROWS = 49;
const A4_WIDTH = 595;
const A4_HEIGHT = 842;

function safeText(value: string): string {
  return value
    .normalize('NFC')
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ')
    .replace(/[’‘]/g, "'")
    .replace(/[–—]/g, '-')
    .replace(/œ/g, 'oe')
    .replace(/Œ/g, 'OE')
    .replace(/[^\u0020-\u007e\u00a0-\u00ff]/gu, '?');
}

function hex(value: string): string {
  return Array.from(safeText(value), (char) => char.charCodeAt(0).toString(16).padStart(2, '0')).join('');
}

export function pdfText(
  value: string,
  x: number,
  y: number,
  size: number,
  font: 'F1' | 'F2' | 'F3' = 'F1',
): string {
  return 'BT /' + font + ' ' + size + ' Tf ' + x + ' ' + y + ' Td <' + hex(value) + '> Tj ET';
}

export function renderPdfPages(
  contents: string[],
  image?: PdfImage,
  stamp?: PdfImage,
  signature?: PdfImage,
): string {
  const pages = contents.length ? contents : [''];
  const firstPageId = 6;
  const nextResourceId = firstPageId + pages.length * 2;
  const imageResources: [string, PdfImage][] = [];
  if (image) imageResources.push(['Logo', image]);
  if (stamp) imageResources.push(['Stamp', stamp]);
  if (signature) imageResources.push(['Signature', signature]);
  let nextImageId = nextResourceId;
  const imageIds = new Map<string, { image: number; alpha?: number }>();
  for (const [name, resource] of imageResources) {
    const ids: { image: number; alpha?: number } = { image: nextImageId++ };
    if (resource.alpha) ids.alpha = nextImageId++;
    imageIds.set(name, ids);
  }
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count ' +
      pages.length +
      ' /Kids [' +
      pages.map((_, i) => firstPageId + i * 2 + ' 0 R').join(' ') +
      '] >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
  ];
  pages.forEach((content, i) => {
    const pageId = firstPageId + i * 2;
    objects.push(
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' +
        A4_WIDTH +
        ' ' +
        A4_HEIGHT +
        '] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >>' +
        (imageResources.length
          ? ' /XObject << ' +
            imageResources
              .map(([name]) => '/' + name + ' ' + imageIds.get(name)?.image + ' 0 R')
              .join(' ') +
            ' >>'
          : '') +
        ' >> /Contents ' +
        (pageId + 1) +
        ' 0 R >>',
    );
    objects.push('<< /Length ' + content.length + ' >>\nstream\n' + content + 'endstream');
  });
  if (imageResources.length) {
    const stream = (resource: PdfImage, mask = '') => {
      const { data, colors, filter } = resource;
      const encoded = data.toString('hex') + '>\n';
      return (
        '<< /Type /XObject /Subtype /Image /Width ' +
        resource.width +
        ' /Height ' +
        resource.height +
        ' /ColorSpace ' +
        (colors === 1 ? '/DeviceGray' : '/DeviceRGB') +
        ' /BitsPerComponent 8 /Filter [/ASCIIHexDecode /' +
        filter +
        '] ' +
        mask +
        ' /Length ' +
        encoded.length +
        ' >>\nstream\n' +
        encoded +
        'endstream'
      );
    };
    for (const [name, resource] of imageResources) {
      const ids = imageIds.get(name)!;
      objects.push(stream(resource, ids.alpha ? '/SMask ' + ids.alpha + ' 0 R' : ''));
      if (resource.alpha)
        objects.push(stream({ ...resource, colors: 1, filter: 'FlateDecode', data: resource.alpha }));
    }
  }
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  objects.forEach((object, i) => {
    offsets.push(pdf.length);
    pdf += i + 1 + ' 0 obj\n' + object + '\nendobj\n';
  });
  const xref = pdf.length;
  pdf +=
    'xref\n0 ' +
    offsets.length +
    '\n0000000000 65535 f \n' +
    offsets
      .slice(1)
      .map((offset) => String(offset).padStart(10, '0') + ' 00000 n \n')
      .join('') +
    'trailer\n<< /Size ' +
    offsets.length +
    ' /Root 1 0 R >>\nstartxref\n' +
    xref +
    '\n%%EOF\n';
  return pdf;
}

export function renderTextPdf(title: string, rows: string[], image?: PdfImage, reference?: string): string {
  const rowsPerPage = image ? 44 : ROWS;
  const lines = rows.flatMap((row) => {
    const value = safeText(row);
    return value.match(new RegExp('.{1,' + WIDTH + '}', 'g')) ?? [''];
  });
  const pages: string[][] = [];
  for (let i = 0; i < lines.length || i === 0; i += rowsPerPage) pages.push(lines.slice(i, i + rowsPerPage));
  const scale = image ? Math.min(185 / image.width, 105 / image.height) : 0;
  const contents = pages.map(
    (page, i) =>
      [
        ...(image
          ? [
              'q ' +
                (image.width * scale).toFixed(3) +
                ' 0 0 ' +
                (image.height * scale).toFixed(3) +
                ' 45 720 cm /Logo Do Q',
            ]
          : []),
        'q',
        '0.05 0.46 0.43 rg ' + (image ? '240 752 355 90' : '0 752 595 90') + ' re f',
        '1 1 1 rg',
        pdfText(title, image ? 256 : 45, 805, title.length > 22 ? 13 : 16),
        ...(reference ? [pdfText('Référence : ' + reference, image ? 256 : 45, 780, 11)] : []),
        'Q',
        ...page.map((row, index) => pdfText(row, 45, (image ? 690 : 730) - index * 14, 9)),
        pdfText('Page ' + (i + 1) + ' / ' + pages.length, 45, 45, 9),
      ].join('\n') + '\n',
  );
  return renderPdfPages(contents, image);
}
