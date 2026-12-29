import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { PrismaSalesDocumentsRepository } from './prisma-sales-documents.repository';

// Le portefeuille commercial a ses propres tests : ici, l’acteur voit toutes les ventes.
jest.mock('./commercial-scope', () => ({
  commercialScope: () => Promise.resolve({}),
  assertCommercialOwner: () => Promise.resolve(),
}));

describe('Accès aux justificatifs et livraisons PDF', () => {
  const tx = {
    user: { findUnique: jest.fn() },
    store: { findMany: jest.fn() },
    userStoreAccess: { findMany: jest.fn() },
    proforma: { findFirst: jest.fn() },
    invoice: { findFirst: jest.fn() },
    companySettings: { findFirst: jest.fn() },
    payment: { findFirst: jest.fn() },
    deliveryNote: { findFirst: jest.fn() },
    creditNote: { findFirst: jest.fn() },
  };
  const transaction = jest.fn((work: (client: typeof tx) => Promise<unknown>) => work(tx));
  const repo = new PrismaSalesDocumentsRepository({
    ...tx,
    $transaction: transaction,
  } as unknown as PrismaService);
  const line = {
    storeId: 'store',
    quantity: new Prisma.Decimal('1.000'),
    unitPrice: new Prisma.Decimal('100.00'),
    discount: new Prisma.Decimal('0.00'),
    taxRate: new Prisma.Decimal('0.0000'),
    lineTotal: new Prisma.Decimal('100.00'),
    product: { name: 'Produit', sku: 'SKU-1' },
  };
  beforeEach(() => {
    jest.clearAllMocks();
    tx.user.findUnique.mockResolvedValue({ status: 'ACTIVE', roles: [] });
    tx.store.findMany.mockResolvedValue([{ id: 'store', name: 'Magasin' }]);
    tx.userStoreAccess.findMany.mockResolvedValue([{ storeId: 'store' }]);
    tx.proforma.findFirst.mockResolvedValue(null);
    tx.invoice.findFirst.mockResolvedValue(null);
    tx.companySettings.findFirst.mockResolvedValue(null);
    tx.payment.findFirst.mockResolvedValue(null);
    tx.deliveryNote.findFirst.mockResolvedValue(null);
  });
  it('refuse le PDF d’un avoir inaccessible par les magasins de sa facture', async () => {
    tx.creditNote.findFirst.mockResolvedValue(null);
    await expect(repo.find('CREDIT_NOTE', 'credit', 'actor')).resolves.toBeNull();
    expect(tx.creditNote.findFirst.mock.calls[0][0].where).toMatchObject({
      id: 'credit',
      invoice: {
        status: 'ISSUED',
        order: {
          lines: {
            some: {},
            every: { storeId: { in: ['store'] } },
          },
        },
      },
    });
  });
  it('filtre les proformas sur les identifiants des magasins accessibles', async () => {
    await repo.find('PROFORMA', 'proforma', 'actor');
    expect(tx.userStoreAccess.findMany).toHaveBeenCalledWith({
      where: { userId: 'actor', user: { status: 'ACTIVE' }, store: { status: 'ACTIVE' } },
      select: { storeId: true },
    });
    expect(tx.proforma.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'proforma', lines: { some: {}, every: { storeId: { in: ['store'] } } } },
      }),
    );
  });
  it('utilise les réglages actuels pour un brouillon sans identité figée', async () => {
    const company = {
      legalName: 'Entreprise actuelle',
      tradeName: 'Nom actuel',
      taxId: '',
      registrationNumber: '',
      legalForm: '',
      address: '',
      phone: '',
      email: '',
      website: '',
      bankName: '',
      bankAccount: '',
      documentFooter: 'Pied de page actuel',
      logoUrl: '',
      stampUrl: '',
      signatureUrl: '',
      timeZone: 'Europe/Paris',
    };
    tx.proforma.findFirst.mockResolvedValue({
      number: 'DEV-1',
      status: 'DRAFT',
      issuedAt: null,
      expiresAt: null,
      total: new Prisma.Decimal('100.00'),
      customer: { name: 'Client', address: null, taxId: null, phone: null },
      companySettings: null,
      lines: [line],
    });
    tx.companySettings.findFirst.mockResolvedValue(company);

    const result = await repo.find('PROFORMA', 'proforma', 'actor');

    expect(tx.companySettings.findFirst).toHaveBeenCalledWith({
      orderBy: { revision: 'desc' },
      select: expect.objectContaining({ legalName: true, timeZone: true }),
    });
    expect(result?.company).toEqual(company);
  });
  it('ne remplace pas l’identité manquante d’un document ancien déjà émis', async () => {
    tx.proforma.findFirst.mockResolvedValue({
      number: 'DEV-ANCIEN',
      status: 'ISSUED',
      issuedAt: new Date('2025-01-01T00:00:00.000Z'),
      expiresAt: null,
      total: new Prisma.Decimal('100.00'),
      customer: { name: 'Client', address: null, taxId: null, phone: null },
      companySettings: null,
      lines: [line],
    });

    const result = await repo.find('PROFORMA', 'proforma', 'actor');

    expect(tx.companySettings.findFirst).not.toHaveBeenCalled();
    expect(result?.company).toBeNull();
  });
  it('ne lit aucun devis sans magasin accessible', async () => {
    tx.userStoreAccess.findMany.mockResolvedValue([]);
    await expect(repo.find('PROFORMA', 'proforma', 'actor')).resolves.toBeNull();
    expect(tx.proforma.findFirst).not.toHaveBeenCalled();
  });
  it('contraint la livraison par la commande et les accès aux deux ensembles de lignes', async () => {
    await expect(repo.find('DELIVERY', 'delivery', 'actor', 'order')).resolves.toBeNull();
    const where = tx.deliveryNote.findFirst.mock.calls[0][0].where;
    expect(where).toMatchObject({ id: 'delivery', orderId: 'order' });
    expect(where.lines).toEqual(where.order.lines);
    expect(where.lines.every.storeId).toEqual({ in: ['store'] });
    expect(transaction).not.toHaveBeenCalled();
  });
  it('contraint les paiements du magasinier à tous les magasins actifs autorisés', async () => {
    await repo.find('PAYMENT', 'payment', 'actor', 'order');
    expect(tx.payment.findFirst.mock.calls[0][0].where).toMatchObject({
      id: 'payment',
      orderId: 'order',
      order: { lines: { some: {}, every: { storeId: { in: ['store'] } } } },
    });
  });
  it('applique la règle administrateur des paiements sans autoriser les magasins inactifs', async () => {
    tx.user.findUnique.mockResolvedValue({ status: 'ACTIVE', roles: [{ roleId: 'admin' }] });
    tx.store.findMany.mockResolvedValue([{ id: 'store' }]);
    await repo.find('PAYMENT', 'payment', 'actor', 'order');
    expect(tx.payment.findFirst.mock.calls[0][0].where.order).toEqual({
      lines: { some: {}, every: { storeId: { in: ['store'] } } },
    });
    expect(tx.userStoreAccess.findMany).not.toHaveBeenCalled();
  });
});
