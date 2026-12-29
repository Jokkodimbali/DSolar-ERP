import { ConflictException, ForbiddenException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { PrismaDeliveriesRepository } from './prisma-deliveries.repository';
import { PrismaOrdersRepository } from './prisma-orders.repository';

// Le portefeuille commercial a ses propres tests : ici, l’acteur voit toutes les ventes.
jest.mock('./commercial-scope', () => ({
  commercialScope: () => Promise.resolve({}),
  assertCommercialOwner: () => Promise.resolve(),
}));

describe('Sécurité des commandes et des livraisons', () => {
  const line = { storeId: 'store-a', productId: 'product', quantity: new Prisma.Decimal(2) };
  const otherLine = { ...line, storeId: 'store-b' };
  const order = { status: 'CANCELLED', lines: [line, otherLine], deliveries: [], payments: [] };
  const tx = {
    $queryRaw: jest.fn(),
    $executeRaw: jest.fn(),
    user: { findUnique: jest.fn() },
    store: { findMany: jest.fn() },
    salesOrder: { findUnique: jest.fn(), findFirst: jest.fn(), update: jest.fn(), create: jest.fn() },
    proforma: { findUnique: jest.fn() },
    deliveryNote: { findFirst: jest.fn(), create: jest.fn(), update: jest.fn() },
    userStoreAccess: { findMany: jest.fn() },
    storeStock: { updateMany: jest.fn() },
    stockMovement: { create: jest.fn() },
    auditLog: { create: jest.fn() },
  };
  const prisma = {
    $transaction: (work: (client: typeof tx) => Promise<unknown>) => work(tx),
  } as unknown as PrismaService;
  const orders = new PrismaOrdersRepository(prisma);
  const deliveries = new PrismaDeliveriesRepository(prisma);

  beforeEach(() => {
    jest.clearAllMocks();
    tx.salesOrder.findUnique.mockResolvedValue(order);
    tx.proforma.findUnique.mockResolvedValue({ status: 'DRAFT', lines: order.lines });
    tx.deliveryNote.findFirst.mockResolvedValue({ status: 'CONFIRMED', order });
    tx.user.findUnique.mockResolvedValue({ status: 'ACTIVE', roles: [] });
    tx.userStoreAccess.findMany.mockResolvedValue([{ storeId: 'store-a' }]);
  });

  const operations: [string, () => Promise<unknown>][] = [
    ['confirmation commande', () => orders.confirm('order', 'actor')],
    ['annulation commande', () => orders.cancel('order', 'actor')],
    ['conversion proforma', () => orders.convert('proforma', 'actor')],
    ['création livraison', () => deliveries.create('order', 'actor', { lines: [] })],
    ['confirmation livraison', () => deliveries.confirm('order', 'delivery', 'actor')],
    ['annulation livraison', () => deliveries.cancel('order', 'delivery', 'actor')],
  ];

  it.each(operations)('refuse un accès partiel avant les règles métier : %s', async (_, run) => {
    await expect(run()).rejects.toBeInstanceOf(ForbiddenException);
    expect(tx.userStoreAccess.findMany).toHaveBeenCalledTimes(1);
    expect(tx.$executeRaw).not.toHaveBeenCalled();
    expect(tx.storeStock.updateMany).not.toHaveBeenCalled();
    expect(tx.salesOrder.update).not.toHaveBeenCalled();
    expect(tx.salesOrder.create).not.toHaveBeenCalled();
    expect(tx.deliveryNote.create).not.toHaveBeenCalled();
    expect(tx.deliveryNote.update).not.toHaveBeenCalled();
  });

  it.each(operations)('conserve les règles de statut pour un acteur autorisé : %s', async (_, run) => {
    tx.userStoreAccess.findMany.mockResolvedValue([{ storeId: 'store-a' }, { storeId: 'store-b' }]);
    await expect(run()).rejects.toBeInstanceOf(ConflictException);
  });

  it('permet à l’administrateur de traiter une commande multi-magasins sans affectations explicites', async () => {
    tx.user.findUnique.mockResolvedValue({ status: 'ACTIVE', roles: [{ roleId: 'admin' }] });
    tx.store.findMany.mockResolvedValue([{ id: 'store-a' }, { id: 'store-b' }]);
    tx.salesOrder.findUnique.mockResolvedValue({
      ...order,
      status: 'DRAFT',
      deliveries: [],
      payments: [],
      invoices: [],
    });

    await orders.cancel('order', 'admin');

    expect(tx.salesOrder.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'order' }, data: { status: 'CANCELLED' } }),
    );
    expect(tx.userStoreAccess.findMany).not.toHaveBeenCalled();
  });

  it('refuse une commande sans magasin même si le nombre de droits est nul', async () => {
    tx.salesOrder.findUnique.mockResolvedValue({ ...order, status: 'DRAFT', lines: [] });
    tx.userStoreAccess.findMany.mockResolvedValue([]);
    await expect(orders.confirm('order', 'actor')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(orders.cancel('order', 'actor')).rejects.toBeInstanceOf(ForbiddenException);
    expect(tx.salesOrder.update).not.toHaveBeenCalled();
  });

  it('refuse une quantité négative masquée par une autre ligne lors de la réservation', async () => {
    tx.userStoreAccess.findMany.mockResolvedValue([{ storeId: 'store-a' }]);
    tx.salesOrder.findUnique.mockResolvedValue({
      ...order,
      status: 'DRAFT',
      lines: [line, { ...line, quantity: new Prisma.Decimal(-1) }],
    });
    await expect(orders.confirm('order', 'actor')).rejects.toBeInstanceOf(ConflictException);
    expect(tx.$executeRaw).not.toHaveBeenCalled();
  });

  it('refuse de réserver le stock si la valorisation historique est incohérente', async () => {
    tx.userStoreAccess.findMany.mockResolvedValue([{ storeId: 'store-a' }]);
    tx.salesOrder.findUnique.mockResolvedValue({
      ...order,
      status: 'DRAFT',
      total: new Prisma.Decimal('200.01'),
      lines: [
        {
          ...line,
          unitPrice: new Prisma.Decimal(100),
          discount: new Prisma.Decimal(0),
          taxRate: new Prisma.Decimal(0),
          lineTotal: new Prisma.Decimal(200),
        },
      ],
    });
    await expect(orders.confirm('order', 'actor')).rejects.toBeInstanceOf(ConflictException);
    expect(tx.$executeRaw).not.toHaveBeenCalled();
    expect(tx.salesOrder.update).not.toHaveBeenCalled();
  });

  it('refuse une quantité négative masquée dans un bon de livraison', async () => {
    tx.userStoreAccess.findMany.mockResolvedValue([{ storeId: 'store-a' }]);
    tx.salesOrder.findUnique.mockResolvedValue({
      ...order,
      status: 'CONFIRMED',
      lines: [line],
      deliveries: [
        {
          id: 'delivery',
          status: 'DRAFT',
          lines: [line, { ...line, quantity: new Prisma.Decimal(-1) }],
        },
      ],
    });
    await expect(deliveries.confirm('order', 'delivery', 'actor')).rejects.toBeInstanceOf(ConflictException);
    expect(tx.storeStock.updateMany).not.toHaveBeenCalled();
    expect(tx.stockMovement.create).not.toHaveBeenCalled();
  });
});
