import { readFileSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';
import type { AccountingExportData } from '../application/accounting.port';
import { buildSyscohadaStatements } from '../domain/syscohada-statements';
import { AccountingExportRenderer } from './accounting-export.renderer';

const logo = readFileSync(__dirname + '/../../sales/infrastructure/assets/d-solar-and-agri.png');
const sample: AccountingExportData = {
  period: {
    id: 'period-id',
    name: 'Exercice comptable 2026',
    startsAt: new Date('2026-01-01T00:00:00.000Z'),
    endsAt: new Date('2026-12-31T00:00:00.000Z'),
    closedAt: null,
  },
  company: {
    name: 'D-Solar and Agri',
    legalName: 'D-Solar and Agri SARL',
    legalForm: 'SARL',
    taxId: '123456',
    registrationNumber: 'SN TEST',
    address: 'Passy, Sénégal',
    phone: '+221 77 000 00 00',
    email: 'compta@example.test',
    website: 'https://example.test',
    footer: 'Capital social',
    timeZone: 'Africa/Dakar',
    logo: { data: logo, mimeType: 'image/png' },
  },
  statements: {
    complete: true,
    provisional: true,
    pendingSources: '1',
    unpostedEntries: 0,
    priorOpenPeriods: 0,
    syscohada: buildSyscohadaStatements([
      { code: '101000', openingDebit: '0', openingCredit: '0', periodDebit: '0', periodCredit: '1000' },
      { code: '571000', openingDebit: '0', openingCredit: '0', periodDebit: '1000', periodCredit: '0' },
    ]),
    coverage: {
      checked: true,
      unvaluedStockItems: '0',
      cashVarianceSessions: '0',
      unreconciledSuspenseBalance: '0.00',
    },
    rows: [],
    incomeStatement: { revenue: '1000.00', expenses: '250.00', result: '750.00' },
    balanceSheet: {
      assets: '1000.00',
      liabilities: '100.00',
      equity: '900.00',
      previousUnallocatedResult: '0.00',
      currentResult: '750.00',
      totalEquity: '900.00',
      totalLiabilitiesAndEquity: '1000.00',
      difference: '0.00',
      balanced: true,
    },
  },
  balance: {
    rows: [{ code: '571', name: 'Caisse', debit: '1000.00', credit: '0.00', balance: '1000.00' }],
    debit: '1000.00',
    credit: '1000.00',
    balanced: true,
  },
  entries: [
    {
      date: new Date('2026-06-15T00:00:00.000Z'),
      journalCode: 'VE',
      journalName: 'Ventes',
      description: 'Vente comptant',
      sourceType: 'INVOICE',
      lines: [
        { accountCode: '571', accountName: 'Caisse', debit: '100.00', credit: '0.00' },
        { accountCode: '701', accountName: 'Ventes', debit: '0.00', credit: '100.00' },
      ],
    },
  ],
};

function readXlsx(buffer: Buffer): Map<string, Buffer> {
  let end = buffer.length - 22;
  while (end >= 0 && buffer.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw new Error('Archive ZIP invalide.');
  const count = buffer.readUInt16LE(end + 10);
  let offset = buffer.readUInt32LE(end + 16);
  const files = new Map<string, Buffer>();
  for (let i = 0; i < count; i++) {
    if (buffer.readUInt32LE(offset) !== 0x02014b50) throw new Error('Répertoire ZIP invalide.');
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    const localOffset = buffer.readUInt32LE(offset + 42);
    const name = buffer.toString('utf8', offset + 46, offset + 46 + nameLength);
    const localNameLength = buffer.readUInt16LE(localOffset + 26);
    const localExtraLength = buffer.readUInt16LE(localOffset + 28);
    const start = localOffset + 30 + localNameLength + localExtraLength;
    files.set(name, inflateRawSync(buffer.subarray(start, start + compressedSize)));
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return files;
}

describe('Exports des documents comptables', () => {
  const renderer = new AccountingExportRenderer();

  it('génère un PDF paginé avec le logo et les contrôles de période', () => {
    const pdf = renderer.pdf(sample);
    expect(pdf.subarray(0, 8).toString('ascii').startsWith('%PDF-1.')).toBe(true);
    expect(pdf.toString('ascii')).toContain('/Subtype /Image');
    expect(pdf.toString('ascii')).toContain(Buffer.from('https://example.test', 'latin1').toString('hex'));
    expect(pdf.toString('ascii')).toContain('%%EOF');
  });

  it('génère un vrai classeur Excel avec ses trois onglets et le logo intégré', () => {
    const xlsx = readXlsx(renderer.xlsx(sample));
    expect(xlsx.get('xl/workbook.xml')?.toString()).toContain('Grand livre');
    expect(xlsx.get('xl/worksheets/sheet1.xml')?.toString()).toContain('SYNTHÈSE FINANCIÈRE');
    expect(xlsx.get('xl/worksheets/sheet1.xml')?.toString()).toContain('https://example.test');
    expect(xlsx.get('xl/worksheets/sheet2.xml')?.toString()).toContain('Caisse');
    expect(xlsx.get('xl/worksheets/sheet3.xml')?.toString()).toContain('Vente comptant');
    expect(xlsx.get('xl/drawings/drawing1.xml')?.toString()).toContain('Logo de l’entreprise');
    expect(xlsx.get('xl/media/logo.png')?.subarray(0, 8)).toEqual(logo.subarray(0, 8));
  });

  it('respecte le retrait du logo configuré dans les exports PDF et Excel', () => {
    const data = { ...sample, company: { ...sample.company, logo: null } };
    expect(renderer.pdf(data).toString('ascii')).not.toContain('/Subtype /Image');
    const xlsx = readXlsx(renderer.xlsx(data));
    expect(xlsx.has('xl/drawings/drawing1.xml')).toBe(false);
    expect(xlsx.has('xl/media/logo.png')).toBe(false);
    expect(xlsx.get('xl/worksheets/sheet1.xml')?.toString()).not.toContain('<drawing');
  });

  it('joint le bilan, le compte de résultat et les flux SYSCOHADA aux deux exports', () => {
    const pdf = renderer.pdf(sample).toString('ascii');
    const hex = (value: string) => Buffer.from(value, 'latin1').toString('hex');
    for (const title of ['BILAN - ACTIF', 'BILAN - PASSIF', 'COMPTE DE R\u00c9SULTAT'])
      expect(pdf).toContain(hex(title));
    const xlsx = readXlsx(renderer.xlsx(sample));
    expect(xlsx.get('xl/workbook.xml')?.toString()).toContain('États SYSCOHADA');
    expect(xlsx.get('xl/worksheets/sheet4.xml')?.toString()).toContain('TOTAL GÉNÉRAL ACTIF');
  });
});
