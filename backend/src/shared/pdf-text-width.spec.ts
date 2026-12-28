import { fitText, textWidth } from './pdf-text-width';

describe('largeur du texte PDF', () => {
  it('mesure selon les chasses Helvetica', () => {
    expect(textWidth('0000', 10)).toBeCloseTo(22.24);
    expect(textWidth('iii', 10)).toBeLessThan(textWidth('MMM', 10));
  });

  it('garde le texte qui tient et abrège le reste', () => {
    expect(fitText('court', 100, 8)).toBe('court');
    const clipped = fitText('une désignation vraiment très longue', 60, 8);
    expect(clipped.endsWith('...')).toBe(true);
    expect(textWidth(clipped, 8)).toBeLessThanOrEqual(60);
  });
});
