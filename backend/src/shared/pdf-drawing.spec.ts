import { drawPdfImage, roundedPdfRect } from './pdf-drawing';

describe('dessin PDF partagé', () => {
  it('ajuste et arrondit une image dans le cadre de découpage demandé', () => {
    const command = drawPdfImage(
      'Logo',
      { width: 2, height: 1 },
      {
        area: { x: 34, y: 750, width: 74, height: 54 },
        clip: { x: 32, y: 748, width: 78, height: 58, radius: 6.75 },
      },
    );

    expect(command).toContain(' W n ');
    expect(command).toContain('74 0 0 37 34.000 758.500 cm /Logo Do Q');
    expect(command.match(/ c /g)).toHaveLength(4);
  });

  it('dessine un cadre arrondi réutilisable avec sa couleur de fond', () => {
    const command = roundedPdfRect({ x: 32, y: 748, width: 78, height: 58, radius: 6.75 }, '1 1 1');

    expect(command.startsWith('q 1 1 1 rg ')).toBe(true);
    expect(command.endsWith(' f Q')).toBe(true);
    expect(command.match(/ c /g)).toHaveLength(4);
  });
});
