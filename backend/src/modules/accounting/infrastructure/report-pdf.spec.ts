import { createPdfReport } from './report-pdf';

const company = {
  name: 'D-Solar and Agri',
  legalName: 'D-Solar and Agri',
  legalForm: 'SARL',
  taxId: '1',
  registrationNumber: 'R',
  address: '',
  phone: '',
  email: '',
  website: '',
  footer: '',
  timeZone: 'Africa/Dakar',
  logo: null,
};

/** Textes réellement écrits dans le PDF. */
function texts(pdf: Buffer): string[] {
  return [...pdf.toString('latin1').matchAll(/<([0-9a-f]+)> Tj/g)].map((match) =>
    Buffer.from(match[1], 'hex').toString('latin1'),
  );
}

describe('rapport PDF', () => {
  const report = createPdfReport(company, 'TITRE', 'Sous-titre');
  report.table(
    [
      { title: 'DATE', width: 58 },
      { title: 'CLIENT', width: 90 },
      { title: 'TTC', width: 80, align: 'right' },
    ],
    [['28/12/2026', 'Coopérative agricole des producteurs de Foundiougne', '20 208 760,00 FCFA']],
  );
  report.note('adresse '.repeat(40).trim() + ' fin-de-ligne');
  const written = texts(report.finish('Note'));

  it('écrit les dates et les montants en entier', () => {
    expect(written).toContain('28/12/2026');
    expect(written).toContain('20 208 760,00 FCFA');
  });

  it('raccourcit un texte trop long sans caractère illisible', () => {
    const client = written.find((value) => value.startsWith('Coop'))!;
    expect(client.endsWith('...')).toBe(true);
    expect(written.join('')).not.toContain('?');
  });

  it('passe à la ligne au lieu de sortir de la page', () => {
    expect(written.some((value) => value.endsWith('fin-de-ligne'))).toBe(true);
    expect(written.every((value) => value.length <= 140)).toBe(true);
  });
});
