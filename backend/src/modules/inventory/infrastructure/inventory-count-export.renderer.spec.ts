import { readFileSync } from 'node:fs';
import type { InventoryCountExportData } from '../application/stock-count.port';
import { InventoryCountExportRenderer } from './inventory-count-export.renderer';

describe('export PDF des inventaires', () => {
  it('applique le découpage arrondi partagé au logo de l’entreprise', () => {
    const logo = readFileSync(__dirname + '/../../sales/infrastructure/assets/d-solar-and-agri.png');
    const data: InventoryCountExportData = {
      session: {
        id: 'count-12345678',
        storeName: 'Magasin principal',
        status: 'DRAFT',
        startedAt: new Date('2026-12-04T09:00:00.000Z'),
        validatedAt: null,
      },
      company: {
        name: 'D-Solar and Agri',
        legalName: 'D-Solar and Agri SARL',
        legalForm: 'SARL',
        taxId: '',
        registrationNumber: '',
        address: '',
        phone: '',
        email: '',
        website: '',
        footer: '',
        timeZone: 'Africa/Dakar',
        logo: { data: logo, mimeType: 'image/png' },
      },
      totals: {
        totalLines: 0,
        countedLines: 0,
        expectedValue: '0.00',
        countedValue: '0.00',
        unpricedLines: 0,
      },
      lines: [],
    };

    const pdf = new InventoryCountExportRenderer().pdf(data).toString('ascii');

    expect(pdf).toContain('/Subtype /Image');
    expect(pdf).toContain(' W n ');
    expect(pdf).toContain('/Logo ');
  });

  it('écrit la référence, la source du coût et le coût unitaire en entier', () => {
    const data = {
      session: {
        id: 'count-12345678',
        storeName: 'Magasin principal',
        status: 'VALIDATED',
        startedAt: new Date('2026-12-04T09:00:00.000Z'),
        validatedAt: new Date('2026-12-04T10:00:00.000Z'),
      },
      company: {
        name: 'D-Solar and Agri',
        legalName: 'D-Solar and Agri',
        footer: '',
        timeZone: 'Africa/Dakar',
        logo: null,
      },
      totals: {
        totalLines: 1,
        countedLines: 1,
        expectedValue: '17600.00',
        countedValue: '15400.00',
        unpricedLines: 0,
      },
      lines: [
        {
          sku: 'DSA-00000016',
          name: 'Tuyau PVC 50',
          unit: 'PIECE',
          expected: '8.000',
          counted: '7.000',
          difference: '-1.000',
          unitCost: '2200.000000',
          costSource: 'CURRENT_CMP',
          costEffectiveAt: new Date('2026-12-04T09:00:00.000Z'),
          expectedValue: '17600.00',
          countedValue: '15400.00',
          reason: 'Manque constaté au comptage',
        },
      ],
    } as unknown as InventoryCountExportData;
    const pdf = new InventoryCountExportRenderer().pdf(data).toString('ascii');
    const hex = (value: string) => Buffer.from(value, 'latin1').toString('hex');
    for (const value of ['DSA-00000016', 'Coût moyen actualisé', '2 200,00', 'Manque constaté au comptage'])
      expect(pdf).toContain('<' + hex(value) + '>');
  });
});
