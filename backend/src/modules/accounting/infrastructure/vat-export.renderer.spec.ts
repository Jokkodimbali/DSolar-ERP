import { inflateRawSync } from 'node:zlib';
import type { MonthlyVatStatement } from '../application/monthly-vat.service';
import { vatPdf, vatXlsx } from './vat-export.renderer';

const company = {
  name: 'D-Solar and Agri',
  legalName: 'D-Solar and Agri SARL',
  legalForm: 'SARL',
  taxId: '123456',
  registrationNumber: 'SN TEST',
  address: '',
  phone: '',
  email: '',
  website: '',
  footer: '',
  timeZone: 'Africa/Dakar',
  logo: null,
};
const sale = (id: string, vat: string) => ({
  id,
  reference: id,
  issuedAt: new Date('2026-12-05T00:00:00.000Z'),
  customer: 'Client',
  customerTaxId: null,
  ht: '100.10',
  vat,
  ttc: '118.12',
});
const data = {
  month: '2026-12',
  warnings: [],
  totals: {
    collected: '36.04',
    credited: '0.00',
    deductibleInvoices: '0.00',
    deductibleExpenses: '0.00',
    supplierCredits: '0.00',
    net: '36.04',
    previousCredit: '0.00',
    payable: '36.04',
    credit: '0.00',
  },
  sales: [sale('FAC-2026-00001', '18.02'), sale('FAC-2026-00002', '18.02')],
  creditNotes: [],
  purchases: [],
  expenses: [],
  supplierCredits: [],
} as unknown as MonthlyVatStatement;

/** Contenu de toutes les entrées du classeur, concaténé. */
function xlsxText(buffer: Buffer) {
  let text = '';
  for (let offset = 0; buffer.readUInt32LE(offset) === 0x04034b50;) {
    const size = buffer.readUInt32LE(offset + 18);
    const start = offset + 30 + buffer.readUInt16LE(offset + 26) + buffer.readUInt16LE(offset + 28);
    text += inflateRawSync(buffer.subarray(start, start + size)).toString('utf8');
    offset = start + size;
  }
  return text;
}

describe('Exports de la TVA', () => {
  it('totalise chaque tableau au centime près et date au format jj/mm/aaaa', () => {
    const pdf = vatPdf(company, data).toString('ascii');
    const hex = (value: string) => Buffer.from(value, 'latin1').toString('hex');
    expect(pdf.startsWith('%PDF-1.')).toBe(true);
    for (const value of ['TOTAL', '36,04 FCFA', '05/12/2026']) expect(pdf).toContain(hex(value));

    const xlsx = xlsxText(vatXlsx(company, data));
    expect(xlsx).toContain('Synthèse TVA');
    expect(xlsx).toContain('<v>200.20</v>');
    expect(xlsx).toContain('05/12/2026');
  });
});
