// Small static PDF 1.4 writer: base fonts, encoded text, no scripts or attachments.
import { PdfImage } from '../../../shared/pdf-image';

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
            imageResources.map(([name]) => '/' + name + ' ' + imageIds.get(name)?.image + ' 0 R').join(' ') +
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
