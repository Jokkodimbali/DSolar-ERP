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
});
