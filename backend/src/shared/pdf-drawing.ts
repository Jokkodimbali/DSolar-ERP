import { PdfImage } from './pdf-image';

export interface PdfBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface RoundedPdfBox extends PdfBox {
  radius: number;
}

export interface PdfImagePlacement {
  area: PdfBox;
  clip?: RoundedPdfBox;
  alignment?: 'center' | 'bottom-left';
  radius?: number;
}

export const PDF_LOGO_RADIUS = 6.75;

function roundedPath({ x, y, width, height, radius }: RoundedPdfBox): string {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2));
  const curve = Number((r * 0.55228475).toFixed(3));
  const right = x + width;
  const top = y + height;
  return [
    x + r + ' ' + y + ' m',
    right - r + ' ' + y + ' l',
    right - r + curve + ' ' + y + ' ' + right + ' ' + (y + r - curve) + ' ' + right + ' ' + (y + r) + ' c',
    right + ' ' + (top - r) + ' l',
    right +
      ' ' +
      (top - r + curve) +
      ' ' +
      (right - r + curve) +
      ' ' +
      top +
      ' ' +
      (right - r) +
      ' ' +
      top +
      ' c',
    x + r + ' ' + top + ' l',
    x + r - curve + ' ' + top + ' ' + x + ' ' + (top - r + curve) + ' ' + x + ' ' + (top - r) + ' c',
    x + ' ' + (y + r) + ' l',
    x + ' ' + (y + r - curve) + ' ' + (x + r - curve) + ' ' + y + ' ' + (x + r) + ' ' + y + ' c',
    'h',
  ].join(' ');
}

export function roundedPdfRect(box: RoundedPdfBox, color: string): string {
  return 'q ' + color + ' rg ' + roundedPath(box) + ' f Q';
}

export function drawPdfImage(
  resource: string,
  image: Pick<PdfImage, 'width' | 'height'>,
  placement: PdfImagePlacement,
): string {
  const { area } = placement;
  const scale = Math.min(area.width / image.width, area.height / image.height);
  const width = Number((image.width * scale).toFixed(3));
  const height = Number((image.height * scale).toFixed(3));
  const alignment = placement.alignment ?? 'center';
  const x = alignment === 'center' ? area.x + (area.width - width) / 2 : area.x;
  const y = alignment === 'center' ? area.y + (area.height - height) / 2 : area.y;
  const clip = placement.clip ?? {
    x,
    y,
    width,
    height,
    radius: placement.radius ?? PDF_LOGO_RADIUS,
  };

  return (
    'q ' +
    roundedPath(clip) +
    ' W n ' +
    width +
    ' 0 0 ' +
    height +
    ' ' +
    x.toFixed(3) +
    ' ' +
    y.toFixed(3) +
    ' cm /' +
    resource +
    ' Do Q'
  );
}
