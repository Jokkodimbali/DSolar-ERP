import { describe, expect, it } from 'vitest';
import { INSTALLATION_PRODUCT_ID, splitInstallation, withInstallation } from './installation.contract';
import { matchesProforma, parsePendingProforma } from './pending-proforma.contract';
import { proformaInput, type LineDraft } from './proforma.contract';
import type { Proforma } from './proforma-view.contract';
import { parseSalesDocumentDraft } from './sales-document-draft.contract';
import { buildProformaPreview } from './sales-document-pricing';

const customer = '11111111-1111-4111-8111-111111111111';
const store = '22222222-2222-4222-8222-222222222222';
const product = '33333333-3333-4333-8333-333333333333';
const goods: LineDraft = {
  productId: product,
  storeId: store,
  quantity: '2',
  unitPrice: '100',
  discount: '0',
  taxRate: '18',
};

function saved(installation?: string): Proforma {
  const line = { ...goods, id: customer, lineTotal: '236.00' };
  return {
    number: 'PF-AB123',
    customerId: customer,
    expiresAt: null,
    lines: installation
      ? [line, { ...line, productId: INSTALLATION_PRODUCT_ID, quantity: '1', unitPrice: installation }]
      : [line],
  } as unknown as Proforma;
}

describe('installation sur un devis', () => {
  it('sépare la ligne d’installation des marchandises', () => {
    const lines = [goods, { ...goods, productId: INSTALLATION_PRODUCT_ID, unitPrice: '50000.00' }];
    expect(splitInstallation(lines)).toEqual({ goods: [goods], installation: '50000' });
    expect(splitInstallation([goods])).toEqual({ goods: [goods], installation: '' });
  });

  it('n’envoie le montant que lorsque l’administrateur le fournit', () => {
    expect(proformaInput(customer, [goods])).not.toHaveProperty('installation');
    expect(proformaInput(customer, [goods], '50000').installation).toBe(50000);
    expect(proformaInput(customer, [goods], '').installation).toBe(0);
    expect(() => proformaInput(customer, [goods], 'abc')).toThrow('installation');
  });

  it('ajoute l’installation à l’aperçu sans TVA', () => {
    const preview = buildProformaPreview(withInstallation([goods], '1000'), () => 'x');
    expect([preview.ht, preview.tax, preview.total]).toEqual(['1200.00', '36.00', '1236.00']);
    expect(withInstallation([goods], '')).toEqual([goods]);
    expect(withInstallation([goods], '0')).toEqual([goods]);
  });

  it('reconnaît le devis enregistré avec ou sans montant fourni', () => {
    const base = { ...proformaInput(customer, [goods]), number: 'PF-AB123' };
    // Commercial : rien n’est envoyé, l’installation saisie par l’admin reste sur le devis.
    expect(matchesProforma(saved('50000.00'), base)).toBe(true);
    expect(matchesProforma(saved('50000.00'), { ...base, installation: 50000 })).toBe(true);
    expect(matchesProforma(saved('50000.00'), { ...base, installation: 0 })).toBe(false);
    expect(matchesProforma(saved(), { ...base, installation: 0 })).toBe(true);
    expect(matchesProforma(saved(), { ...base, installation: 50000 })).toBe(false);
  });

  it('conserve le montant dans la demande en attente et le brouillon local', () => {
    const pending = { ...proformaInput(customer, [goods], '50000'), number: 'PF-AB123' };
    expect(parsePendingProforma(pending).installation).toBe(50000);

    const draft = {
      version: 1,
      kind: 'proforma',
      savedAt: 1,
      step: 1,
      customerId: '',
      customerMode: 'existing',
      customerQuery: '',
      manualCustomer: { name: '', taxId: '', phone: '', email: '', address: '' },
      lines: [goods],
      expiry: '',
      selectedOrderId: '',
      orderQuery: '',
      orderPage: 1,
      deliveryValues: {},
    };
    expect(parseSalesDocumentDraft({ ...draft, installation: '50000' }).installation).toBe('50000');
    expect(parseSalesDocumentDraft(draft).installation).toBe('');
  });
});
