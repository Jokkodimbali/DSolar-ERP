import { ConflictException, ForbiddenException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { PrismaInvoicesRepository } from './prisma-invoices.repository';

describe('PrismaInvoicesRepository', () => {
  const orderId = '00000000-0000-4000-8000-000000000001';
  const actorId = '00000000-0000-4000-8000-000000000002';
  const storeId = '00000000-0000-4000-8000-000000000003';
  const productId = '00000000-0000-4000-8000-000000000004';
  const invoiceId = '00000000-0000-4000-8000-000000000005';
  const decimal = (value: string) => new Prisma.Decimal(value);
  const order = {
    id: orderId,
    customerId: actorId,
    status: 'CONFIRMED',
    total: decimal('118'),
    invoices: [],
    lines: [
      {
        storeId,
        productId,
        quantity: decimal('2'),
        unitPrice: decimal('50'),
        discount: decimal('0'),
        taxRate: decimal('18'),
        lineTotal: decimal('118'),
      },
    ],
  };
  const tx = {
    $queryRaw: jest.fn(),
    user: { findUnique: jest.fn() },
    store: { findMany: jest.fn() },
    salesOrder: { findUnique: jest.fn() },
    userStoreAccess: { findMany: jest.fn() },
    invoice: { create: jest.fn(), findUnique: jest.fn(), findMany: jest.fn(), update: jest.fn() },
    invoiceLine: { update: jest.fn() },
    auditLog: { create: jest.fn() },
  };
  const prisma = {
    $transaction: jest.fn((callback: (client: typeof tx) => Promise<unknown>) => callback(tx)),
  };
  const repository = new PrismaInvoicesRepository(prisma as unknown as PrismaService);

  beforeEach(() => {
    jest.clearAllMocks();
    tx.user.findUnique.mockResolvedValue({ status: 'ACTIVE', roles: [] });
    tx.userStoreAccess.findMany.mockResolvedValue([{ storeId }]);
    tx.salesOrder.findUnique.mockResolvedValue(order);
    tx.invoice.create.mockResolvedValue({ id: invoiceId });
    tx.invoice.update.mockResolvedValue({ id: invoiceId });
    tx.invoiceLine.update.mockResolvedValue({});
    tx.auditLog.create.mockResolvedValue({});
  });

  // prettier-ignore
  it('filtre les factures sur les magasins et utilisateurs actifs', async () => {
    await repository.list(actorId);
    expect(tx.invoice.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { order: { lines: { some: {}, every: { storeId: { in: [storeId] } } } } },
    }));
  });

  // prettier-ignore
  it('exige un accès à un magasin actif pour créer une facture', async () => {
    await repository.createFromOrder(orderId, actorId);
    expect(tx.userStoreAccess.findMany).toHaveBeenCalledWith({
      where: { userId: actorId, user: { status: 'ACTIVE' }, store: { status: 'ACTIVE' } },
      select: { storeId: true },
    });
  });

  it('calcule HT, TVA et TTC sans arrondi flottant', async () => {
    await repository.createFromOrder(orderId, actorId);
    const call = tx.invoice.create.mock.calls[0][0];
    expect(call.data.totalHt.equals(decimal('100'))).toBe(true);
    expect(call.data.totalTax.equals(decimal('18'))).toBe(true);
    expect(call.data.totalTtc.equals(decimal('118'))).toBe(true);
    expect(call.data.lines.create[0].taxAmount.equals(decimal('18'))).toBe(true);
  });

  it('modifie les montants d’une facture brouillon et recalcule ses totaux', async () => {
    tx.invoice.findUnique.mockResolvedValue({
      id: invoiceId,
      orderId,
      status: 'DRAFT',
      allocations: [],
      creditNotes: [],
      lines: [{ id: 'invoice-line', productId, quantity: decimal('2') }],
      order: { lines: order.lines },
    });
    await repository.update(
      invoiceId,
      { lines: [{ id: 'invoice-line', unitPrice: '60', discount: '0', taxRate: '18' }] },
      actorId,
    );
    expect(tx.invoiceLine.update).toHaveBeenCalledWith({
      where: { id: 'invoice-line' },
      data: expect.objectContaining({
        unitPrice: decimal('60'),
        discount: decimal('0'),
        taxRate: decimal('18'),
        taxAmount: decimal('21.6'),
        lineTotal: decimal('141.6'),
      }),
    });
    expect(tx.invoice.update).toHaveBeenCalledWith({
      where: { id: invoiceId },
      data: { totalHt: decimal('120'), totalTax: decimal('21.6'), totalTtc: decimal('141.6') },
      include: { lines: true },
    });
    expect(tx.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ action: 'INVOICE_UPDATED', entityId: invoiceId }),
    });
  });

  it('refuse de modifier une facture déjà émise', async () => {
    tx.invoice.findUnique.mockResolvedValue({
      id: invoiceId,
      status: 'ISSUED',
      allocations: [],
      creditNotes: [],
      lines: [],
      order: { lines: order.lines },
    });
    await expect(
      repository.update(
        invoiceId,
        { lines: [{ id: 'line', unitPrice: '1', discount: '0', taxRate: '0' }] },
        actorId,
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(tx.invoiceLine.update).not.toHaveBeenCalled();
  });

  it('associe le magasin au journal de création de facture', async () => {
    await repository.createFromOrder(orderId, actorId);
    expect(tx.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: 'INVOICE_CREATED',
        storeId,
        payload: { orderId, storeIds: [storeId] },
      }),
    });
  });

  it('journalise une facture multi-magasins sans attribuer un magasin arbitraire', async () => {
    const secondStoreId = '00000000-0000-4000-8000-000000000006';
    tx.salesOrder.findUnique.mockResolvedValue({
      ...order,
      lines: [
        { ...order.lines[0], quantity: decimal('1'), lineTotal: decimal('59') },
        { ...order.lines[0], storeId: secondStoreId, quantity: decimal('1'), lineTotal: decimal('59') },
      ],
    });
    tx.userStoreAccess.findMany.mockResolvedValue([{ storeId }, { storeId: secondStoreId }]);
    await repository.createFromOrder(orderId, actorId);
    const audit = tx.auditLog.create.mock.calls[0][0].data;
    expect(audit.storeId).toBeUndefined();
    expect(audit.payload.storeIds).toEqual([storeId, secondStoreId]);
  });

  it('facture une quantité fractionnaire avec le même arrondi que le devis', async () => {
    tx.salesOrder.findUnique.mockResolvedValue({
      ...order,
      total: decimal('0.04'),
      lines: [
        {
          ...order.lines[0],
          quantity: decimal('0.025'),
          unitPrice: decimal('1'),
          taxRate: decimal('18'),
          lineTotal: decimal('0.04'),
        },
      ],
    });
    await repository.createFromOrder(orderId, actorId);
    const data = tx.invoice.create.mock.calls[0][0].data;
    expect(data.totalHt.toFixed(2)).toBe('0.03');
    expect(data.totalTax.toFixed(2)).toBe('0.01');
    expect(data.totalTtc.toFixed(2)).toBe('0.04');
  });

  it('refuse un total de ligne historique incohérent', async () => {
    tx.salesOrder.findUnique.mockResolvedValue({
      ...order,
      lines: [{ ...order.lines[0], lineTotal: decimal('117') }],
    });
    await expect(repository.createFromOrder(orderId, actorId)).rejects.toThrow(ConflictException);
    expect(tx.invoice.create).not.toHaveBeenCalled();
  });

  it('refuse une seconde facture pour la même commande', async () => {
    tx.salesOrder.findUnique.mockResolvedValue({
      ...order,
      invoices: [{ id: invoiceId }],
    });
    await expect(repository.createFromOrder(orderId, actorId)).rejects.toThrow(ConflictException);
    expect(tx.invoice.create).not.toHaveBeenCalled();
  });

  it('refuse une facture si le total ne correspond pas à la commande', async () => {
    tx.salesOrder.findUnique.mockResolvedValue({ ...order, total: decimal('117') });
    await expect(repository.createFromOrder(orderId, actorId)).rejects.toThrow(ConflictException);
  });

  it('refuse une commande sans magasin avant de créer la facture', async () => {
    tx.salesOrder.findUnique.mockResolvedValue({ ...order, lines: [] });
    await expect(repository.createFromOrder(orderId, actorId)).rejects.toThrow(ForbiddenException);
    expect(tx.invoice.create).not.toHaveBeenCalled();
  });

  it('refuse la facturation sans accès au magasin', async () => {
    tx.userStoreAccess.findMany.mockResolvedValue([]);
    await expect(repository.createFromOrder(orderId, actorId)).rejects.toThrow(ForbiddenException);
  });

  it('interdit l’annulation directe d’une facture émise', async () => {
    tx.invoice.findUnique.mockResolvedValue({
      id: invoiceId,
      status: 'ISSUED',
      order: { lines: order.lines },
      allocations: [],
      creditNotes: [],
    });
    await expect(repository.cancel(invoiceId, actorId)).rejects.toThrow(ConflictException);
    expect(tx.invoice.update).not.toHaveBeenCalled();
  });
});
