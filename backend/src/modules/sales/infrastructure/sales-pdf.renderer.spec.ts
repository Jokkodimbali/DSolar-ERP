import { NotFoundException } from '@nestjs/common';
import { SalesDocumentsService } from '../application/sales-documents.service';
import { SalesDocument } from '../application/sales-documents.port';
import { quantityFr } from './commercial-pdf';
import { SalesPdfRenderer } from './sales-pdf.renderer';

describe('Documents PDF commerciaux', () => {
  const doc: SalesDocument = {
    kind: 'INVOICE',
    number: 'FAC-1',
    status: 'DRAFT',
    issuedAt: null,
    customer: { name: 'Client', address: null, taxId: null, phone: null, email: null },
    lines: [
      {
        sku: 'SOL',
        name: 'Centrale',
        quantity: '1.000',
        unitPrice: '100.00',
        discount: '0.00',
        taxRate: '18.0000',
        taxAmount: '18.00',
        total: '118.00',
      },
    ],
    totalHt: '100.00',
    totalTax: '18.00',
    totalTtc: '118.00',
  };
  it('produit un PDF avec les montants stockés et un statut brouillon', () => {
    const data = new SalesPdfRenderer().render(doc).toString('ascii');
    expect(data.startsWith('%PDF-1.4')).toBe(true);
    expect(data).toContain(Buffer.from('TOTAL TTC : 118,00 FCFA', 'latin1').toString('hex'));
    expect(data).toContain(Buffer.from('APERÇU · BROUILLON', 'latin1').toString('hex'));
    expect(data).toContain(Buffer.from('P.U. HT', 'latin1').toString('hex'));
    expect(data).toContain(Buffer.from('PRIX TTC', 'latin1').toString('hex'));
    expect(data).toContain(Buffer.from('18 %', 'latin1').toString('hex'));
    expect(data).toContain(Buffer.from('18,00 FCFA', 'latin1').toString('hex'));
    expect(data).not.toContain(Buffer.from('012685254', 'latin1').toString('hex'));
    expect(data).toContain('/Subtype /Image');
    expect(data).toContain('/Logo Do');
    expect(data).toContain(' W n ');
  });
  it('affiche le total HT et le total TVA sur la facture comme sur le devis', () => {
    for (const kind of ['INVOICE', 'PROFORMA'] as const) {
      const data = new SalesPdfRenderer().render({ ...doc, kind }).toString('ascii');
      expect(data).toContain(Buffer.from('Total HT  100,00 FCFA', 'latin1').toString('hex'));
      expect(data).toContain(Buffer.from('TVA  18,00 FCFA', 'latin1').toString('hex'));
    }
  });
  it('affiche les quantités sans zéros décimaux inutiles', () => {
    const data = new SalesPdfRenderer().render(doc).toString('ascii');
    expect(data).not.toContain(Buffer.from('1,000', 'latin1').toString('hex'));
    expect(quantityFr('10')).toBe('10');
    expect(quantityFr('10.000')).toBe('10');
    expect(quantityFr('1.500')).toBe('1,5');
    expect(quantityFr('1500.000')).toBe('1 500');
  });
  it('affiche l’adresse de livraison du devis dans le PDF', () => {
    const deliveryAddress = 'Pikine, Rufisque';
    const data = new SalesPdfRenderer()
      .render({ ...doc, kind: 'PROFORMA', deliveryAddress })
      .toString('ascii');

    expect(data).toContain(
      Buffer.from('Adresse de livraison : ' + deliveryAddress, 'latin1').toString('hex'),
    );
  });
  it('affiche toutes les lignes de l’adresse de l’entreprise dans l’entête', () => {
    const address =
      'Cité Arafat, Villa 24, Route de Nioro, Commune de Passy, Département de Foundiougne, Région de Fatick, Sénégal';
    const data = new SalesPdfRenderer()
      .render({
        ...doc,
        kind: 'PROFORMA',
        company: {
          legalName: 'D-Solar and Agri',
          tradeName: 'D-Solar and Agri',
          taxId: '',
          registrationNumber: '',
          legalForm: '',
          address,
          phone: '',
          email: '',
          website: '',
          bankName: '',
          bankAccount: '',
          documentFooter: '',
        },
      })
      .toString('ascii');

    expect(data).toContain(Buffer.from('Cité Arafat, Villa 24', 'latin1').toString('hex'));
    expect(data).toContain(Buffer.from('Région de Fatick, Sénégal', 'latin1').toString('hex'));
  });
  it('augmente la taille du texte sur toutes les sections du devis proforma', () => {
    const data = new SalesPdfRenderer()
      .render({ ...doc, kind: 'PROFORMA', number: 'PF-ABCDE' })
      .toString('ascii');

    expect(data).toContain('/F3 12 Tf');
    expect(data).toContain('/F3 9.6 Tf');
    expect(data).toContain('/F2 9.4 Tf');
    expect(data).toContain(Buffer.from('TOTAL TTC : 118,00 FCFA', 'latin1').toString('hex'));
  });
  it('garde sur une page un devis de six lignes avec son total et sa zone de signature', () => {
    const products = [
      'Panneau solaire monocristallin 550 W',
      'Pompe solaire immergée 2 HP',
      'Batterie lithium 5 kWh',
      'Onduleur hybride 5 kW',
      'Régulateur MPPT 40 A',
      'Câble solaire 6 mm² (mètre)',
    ];
    const lines = products.map((name, index) => ({
      ...doc.lines[0],
      sku: 'PROD-' + index,
      name,
    }));
    const data = new SalesPdfRenderer()
      .render({
        ...doc,
        kind: 'PROFORMA',
        number: 'PF-SIX-LINES',
        customer: {
          ...doc.customer,
          address:
            'Cité Arafat, Villa 24, Route de Nioro, Commune de Passy, Département de Foundiougne, Région de Fatick, Sénégal',
        },
        lines,
        totalHt: '1600000.00',
        totalTax: '288000.00',
        totalTtc: '1888000.00',
      })
      .toString('ascii');

    expect(Number(data.match(/\/Count (\d+)/)?.[1])).toBe(1);
    expect(data).not.toContain(Buffer.from('Suite du document à la page suivante', 'latin1').toString('hex'));
    for (const name of products) expect(data).toContain(Buffer.from(name, 'latin1').toString('hex'));
    expect(data).toContain(Buffer.from('Cité Arafat, Villa 24', 'latin1').toString('hex'));
    expect(data).toContain(Buffer.from('Région de Fatick, Sénégal', 'latin1').toString('hex'));
    expect(data).toContain(Buffer.from('TOTAL TTC : 1 888 000,00 FCFA', 'latin1').toString('hex'));
    expect(data).toContain(Buffer.from("CACHET ET SIGNATURE DE L'ENTREPRISE", 'latin1').toString('hex'));
  });
  const hex = (value: string) => Buffer.from(value, 'latin1').toString('hex');
  const company = {
    legalName: 'D-Solar and Agri',
    tradeName: 'D-Solar and Agri',
    taxId: '',
    registrationNumber: '',
    legalForm: '',
    shareCapital: '10000000',
    address: '',
    phone: '',
    email: '',
    website: '',
    bankName: '',
    bankAccount: '',
    documentFooter: '',
  };
  it('affiche le capital social en entête du devis, sans les mots préparé, estimé ni taxe', () => {
    const data = new SalesPdfRenderer().render({ ...doc, kind: 'PROFORMA', company }).toString('ascii');
    expect(data).toContain(hex('Capital social : 10 000 000 FCFA'));
    expect(data).toContain(hex('TVA'));
    expect(data).not.toContain(hex('PRÉPARÉ'));
    expect(data).not.toContain(hex('estimé'));
    expect(data).not.toContain(hex('Taxes'));
  });
  it('affiche le compte qui a créé la facture', () => {
    const data = new SalesPdfRenderer()
      .render({ ...doc, company, createdBy: 'Awa Commerciale' })
      .toString('ascii');
    expect(data).toContain(hex('Facture créée par : Awa Commerciale'));
    expect(data).toContain(hex('Capital social : 10 000 000 FCFA'));
  });
  it('intègre le logo téléversé comme image PDF sans modifier les montants', () => {
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DQAAAEgQGALFXOsAAAAABJRU5ErkJggg==',
      'base64',
    );
    const data = new SalesPdfRenderer()
      .render({ ...doc, logo: { mimeType: 'image/png', data: png } })
      .toString('ascii');
    expect(data).toContain('/Subtype /Image');
    expect(data).toContain('/Logo Do');
    expect(data).toContain(Buffer.from('TOTAL TTC : 118,00 FCFA', 'latin1').toString('hex'));
  });
  it('pagine une longue facture A4 et réserve le cachet et la signature de l’entreprise sur la dernière page', () => {
    const stampImage = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DQAAAEgQGALFXOsAAAAABJRU5ErkJggg==',
      'base64',
    );
    const lines = Array.from({ length: 50 }, (_, index) => ({
      ...doc.lines[0],
      sku: 'SOL-' + (index + 1),
      name: 'Centrale solaire numéro ' + (index + 1),
    }));
    const data = new SalesPdfRenderer()
      .render({
        ...doc,
        number: 'FAC-50',
        lines,
        stamp: { mimeType: 'image/png', data: stampImage },
        signature: { mimeType: 'image/png', data: stampImage },
        totalHt: '5000.00',
        totalTax: '900.00',
        totalTtc: '5900.00',
      })
      .toString('ascii');
    const pageCount = Number(data.match(/\/Count (\d+)/)?.[1]);
    expect(pageCount).toBeGreaterThan(1);
    expect(data).toContain('/MediaBox [0 0 595 842]');
    for (const value of ['TOTAL TTC : 5 900,00 FCFA', "CACHET ET SIGNATURE DE L'ENTREPRISE"]) {
      expect(data.split(Buffer.from(value, 'latin1').toString('hex'))).toHaveLength(2);
    }
    expect(data.split(Buffer.from('SIGNATURE DU CLIENT', 'latin1').toString('hex'))).toHaveLength(1);

    const pageStreams = Array.from(data.matchAll(/\/Type \/Page\b[\s\S]*?\/Contents (\d+) 0 R/g), (match) => {
      const contentId = match[1];
      return (
        data.match(
          new RegExp(contentId + ' 0 obj\\n<< \/Length \\d+ >>\\nstream\\n([\\s\\S]*?)endstream'),
        )?.[1] ?? ''
      );
    });
    expect(pageStreams).toHaveLength(pageCount);
    const signatureHeading = Buffer.from("CACHET ET SIGNATURE DE L'ENTREPRISE", 'latin1').toString('hex');
    expect(pageStreams.slice(0, -1).join('\n')).not.toContain(signatureHeading);
    expect(pageStreams.at(-1)).toContain(signatureHeading);
    expect(pageStreams.at(-1)).toContain('36 90 523 80 re f');
    for (const imageCommand of ['/Stamp Do', '/Signature Do']) {
      expect(pageStreams.slice(0, -1).join('\n')).not.toContain(imageCommand);
      expect(pageStreams.at(-1)).toContain(imageCommand);
    }
  });
  it('génère un avoir avec la référence de facture et les montants fiscaux enregistrés', () => {
    const data = new SalesPdfRenderer()
      .render({
        kind: 'CREDIT_NOTE',
        number: 'AV-1',
        status: 'ISSUED',
        issuedAt: new Date('2026-11-26'),
        customer: doc.customer,
        invoiceNumber: 'FAC-1',
        reason: 'Correction de prix',
        amount: '59.00',
        netAmount: '50.00',
        taxAmount: '9.00',
        lines: [{ sku: 'SOL', name: 'Centrale', netAmount: '50.00', taxAmount: '9.00' }],
      })
      .toString('ascii');
    for (const row of ['TOTAL HT : 50,00 FCFA', 'TOTAL TVA : 9,00 FCFA', 'TOTAL TTC : 59,00 FCFA']) {
      expect(data).toContain(Buffer.from(row, 'latin1').toString('hex'));
    }
  });
  const delivery = (names: string[]): SalesDocument => ({
    kind: 'DELIVERY',
    number: 'BL-1',
    status: 'CONFIRMED',
    issuedAt: new Date('2026-12-28'),
    customer: doc.customer,
    orderNumber: 'CMD-1',
    lines: names.map((name) => ({ sku: 'SOL', name, quantity: '1.000', store: 'A' })),
  });
  it('pagine les lignes et conserve les offsets xref exacts', () => {
    const data = new SalesPdfRenderer()
      .render(delivery(Array.from({ length: 30 }, () => 'ligne')))
      .toString('ascii');
    expect(Number(data.match(/\/Count (\d+)/)?.[1])).toBeGreaterThan(1);
    const xref = Number(data.match(/startxref\n(\d+)/)?.[1]);
    expect(data.slice(xref, xref + 4)).toBe('xref');
    const entries = data.slice(xref).split('\n').slice(3, 9);
    entries.forEach((entry, index) =>
      expect(data.slice(Number(entry.slice(0, 10))).startsWith(index + 1 + ' 0 obj')).toBe(true),
    );
  });
  it('encode les caractères spéciaux au lieu de les insérer comme opérateurs PDF', () => {
    const data = new SalesPdfRenderer().render(delivery(['(x) /JavaScript \\'])).toString('ascii');
    expect(data).not.toContain('/JavaScript');
  });
  it('génère un bon de livraison sans divulguer les prix', () => {
    const data = new SalesPdfRenderer()
      .render({
        kind: 'DELIVERY',
        number: 'BL-1',
        status: 'CONFIRMED',
        issuedAt: new Date('2026-11-01'),
        customer: doc.customer,
        orderNumber: 'CMD-1',
        lines: [{ sku: 'SOL', name: 'Centrale', quantity: '2.000', store: 'M1 - Dakar' }],
      })
      .toString('ascii');
    expect(data).toContain(Buffer.from('Total des quantités : 2', 'latin1').toString('hex'));
    expect(data).not.toContain(Buffer.from('2,000', 'latin1').toString('hex'));
    expect(data).not.toContain(Buffer.from('Prix unitaire', 'latin1').toString('hex'));
  });
  it('marque un règlement contrepassé comme non valide', () => {
    const data = new SalesPdfRenderer()
      .render({
        kind: 'PAYMENT',
        number: 'payment-id',
        status: 'REVERSED',
        issuedAt: new Date('2026-11-01'),
        customer: doc.customer,
        orderNumber: 'CMD-1',
        installmentNumber: 3,
        amount: '15000.00',
        method: 'CASH',
        externalReference: null,
        reversals: [{ amount: '15000.00', createdAt: new Date('2026-11-02') }],
      })
      .toString('ascii');
    expect(data).toContain(Buffer.from('JUSTIFICATIF DE PAIEMENT - NON VALIDE', 'latin1').toString('hex'));
    expect(data).toContain(Buffer.from('MONTANT ENREGISTRÉ : 15 000,00 FCFA', 'latin1').toString('hex'));
    expect(data).toContain(Buffer.from('Contrepassation du 02/11/2026', 'latin1').toString('hex'));
    expect(data).toContain(Buffer.from('-15 000,00 FCFA', 'latin1').toString('hex'));
  });
  it('refuse un document rattaché à une commande sans identifiant de commande', async () => {
    const repository = { find: jest.fn() };
    const service = new SalesDocumentsService(repository, { render: jest.fn() });
    await expect(service.download('PAYMENT', 'id', 'actor')).rejects.toBeInstanceOf(NotFoundException);
    expect(repository.find).not.toHaveBeenCalled();
  });
  it('transmet l’identifiant de la commande à la lecture sécurisée', async () => {
    const repository = { find: jest.fn().mockResolvedValue(null) };
    const service = new SalesDocumentsService(repository, { render: jest.fn() });
    await expect(service.download('DELIVERY', 'id', 'actor', 'order')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(repository.find).toHaveBeenCalledWith('DELIVERY', 'id', 'actor', 'order');
  });
  it('refuse la génération avant tout rendu si le document est inaccessible', async () => {
    const repository = { find: jest.fn().mockResolvedValue(null) };
    const renderer = { render: jest.fn() };
    const service = new SalesDocumentsService(repository, renderer);
    await expect(service.download('INVOICE', 'id', 'actor')).rejects.toBeInstanceOf(NotFoundException);
    expect(repository.find).toHaveBeenCalledWith('INVOICE', 'id', 'actor');
    expect(renderer.render).not.toHaveBeenCalled();
  });
  it('présente avoir, livraison et reçu comme la facture, avec une référence courte', () => {
    const common = { issuedAt: new Date('2026-12-28'), customer: doc.customer, company };
    const documents: SalesDocument[] = [
      {
        ...common,
        kind: 'DELIVERY',
        number: 'BL-1E2CE17B-FCEF-4358-830D-1D7837F28AD9',
        status: 'CONFIRMED',
        orderNumber: 'CMD-1',
        lines: [{ sku: 'SOL', name: 'Centrale', quantity: '2.000', store: 'A - Dépôt' }],
      },
      {
        ...common,
        kind: 'PAYMENT',
        number: '672e9ef9-aa37-46b0-b8fd-116fd2f59d8a',
        status: 'RECEIVED',
        orderNumber: 'CMD-1',
        installmentNumber: 1,
        amount: '1000.00',
        method: 'CASH',
        externalReference: null,
        reversals: [],
      },
    ];
    const references = ['BL-1E2CE17B', 'REC-672E9EF9'];
    documents.forEach((document, index) => {
      const data = new SalesPdfRenderer().render(document).toString('ascii');
      expect(data).toContain('<' + hex(references[index]) + '>');
      expect(data).not.toContain(
        '/BaseFont /Courier /Encoding /WinAnsiEncoding >>\nendobj\n4 0 obj\n<< /Type /Page ',
      );
      expect(data).not.toContain('/F1 9 Tf');
      expect(data).toContain('/Logo Do');
    });
  });
  it('accorde le statut de la facture au féminin', () => {
    const data = new SalesPdfRenderer().render({ ...doc, status: 'ISSUED' }).toString('ascii');
    expect(data).toContain(hex('STATUT : ÉMISE'));
  });
  it('dessine l’avoir et le bon de livraison en tableaux avec leurs signatures', () => {
    const common = { issuedAt: new Date('2026-12-28'), customer: doc.customer, company };
    const delivery = new SalesPdfRenderer()
      .render({
        ...common,
        kind: 'DELIVERY',
        number: 'BL-1',
        status: 'CONFIRMED',
        orderNumber: 'CMD-1',
        lines: [{ sku: 'SOL', name: 'Centrale', quantity: '2.000', store: 'A - Dépôt' }],
      })
      .toString('ascii');
    for (const text of [
      'DÉSIGNATION',
      'MAGASIN',
      'QUANTITÉ',
      'LIVRÉ PAR',
      'REÇU PAR',
      'Total des quantités : 2',
    ])
      expect(delivery).toContain(hex(text));
    const credit = new SalesPdfRenderer()
      .render({
        ...common,
        kind: 'CREDIT_NOTE',
        number: 'AV-1',
        status: 'ISSUED',
        invoiceNumber: 'FAC-1',
        reason: 'Retour',
        amount: '59.00',
        netAmount: '50.00',
        taxAmount: '9.00',
        lines: [{ sku: 'SOL', name: 'Centrale', netAmount: '50.00', taxAmount: '9.00' }],
      })
      .toString('ascii');
    for (const text of [
      'DÉSIGNATION',
      'MONTANT HT',
      'TVA',
      'MONTANT TTC',
      '59,00',
      "CACHET ET SIGNATURE DE L'ENTREPRISE",
    ])
      expect(credit).toContain(hex(text));
  });
});
