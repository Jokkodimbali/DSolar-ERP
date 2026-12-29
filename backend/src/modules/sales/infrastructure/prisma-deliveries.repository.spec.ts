import { ConflictException, ForbiddenException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaDeliveriesRepository } from './prisma-deliveries.repository';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';

// Le portefeuille commercial a ses propres tests : ici, l’acteur voit toutes les ventes.
jest.mock('./commercial-scope', () => ({
  commercialScope: () => Promise.resolve({}),
  assertCommercialOwner: () => Promise.resolve(),
}));

describe('PrismaDeliveriesRepository', () => {
  const orderId = '00000000-0000-4000-8000-000000000001';
  const deliveryId = '00000000-0000-4000-8000-000000000002';
  const storeId = '00000000-0000-4000-8000-000000000003';
  const productId = '00000000-0000-4000-8000-000000000004';
  const actorId = '00000000-0000-4000-8000-000000000005';
  const line = (quantity: string) => ({
    storeId,
    productId,
    quantity: new Prisma.Decimal(quantity),
  });
  const order = (quantity: string, deliveries: unknown[] = []) => ({
    id: orderId,
    status: 'CONFIRMED',
    lines: [line(quantity)],
    deliveries,
  });

  const tx = {
    $queryRaw: jest.fn(),
    user: { findUnique: jest.fn() },
    store: { findMany: jest.fn() },
    userStoreAccess: { findMany: jest.fn() },
    salesOrder: {
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      update: jest.fn(),
    },
    deliveryNote: {
      create: jest.fn(),
      update: jest.fn(),
      findFirst: jest.fn(),
      findMany: jest.fn(),
      findUnique: jest.fn(),
      findUniqueOrThrow: jest.fn(),
    },
    deliveryLine: { deleteMany: jest.fn(), createMany: jest.fn() },
    storeStock: { updateMany: jest.fn() },
    stockMovement: { create: jest.fn() },
    auditLog: { create: jest.fn() },
  };
  const prisma = {
    $transaction: jest.fn((callback: (client: typeof tx) => Promise<unknown>) => callback(tx)),
  };
  const repository = new PrismaDeliveriesRepository(prisma as unknown as PrismaService);

  beforeEach(() => {
    jest.clearAllMocks();
    tx.user.findUnique.mockResolvedValue({ status: 'ACTIVE', roles: [] });
    tx.userStoreAccess.findMany.mockResolvedValue([{ storeId }]);
    tx.deliveryNote.findUnique.mockResolvedValue(null);
    tx.storeStock.updateMany.mockResolvedValue({ count: 1 });
    tx.stockMovement.create.mockResolvedValue({});
    tx.auditLog.create.mockResolvedValue({});
    tx.deliveryNote.update.mockResolvedValue({ id: deliveryId, status: 'CONFIRMED' });
    tx.salesOrder.update.mockResolvedValue({});
  });

  it('filtre les bons consultables par utilisateur et magasin actifs', async () => {
    tx.deliveryNote.findMany.mockResolvedValue([]);
    await repository.list(orderId, actorId);
    expect(tx.deliveryNote.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          orderId,
          order: { lines: { some: {}, every: { storeId: { in: [storeId] } } } },
        },
      }),
    );
  });

  it('filtre la lecture d’un bon par utilisateur et magasin actifs', async () => {
    tx.deliveryNote.findFirst.mockResolvedValue(null);
    await repository.find(orderId, deliveryId, actorId);
    expect(tx.deliveryNote.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: deliveryId,
          orderId,
          order: { lines: { some: {}, every: { storeId: { in: [storeId] } } } },
        },
      }),
    );
  });

  it('rejoue la même création sans nouvelle écriture et refuse une demande différente', async () => {
    tx.salesOrder.findUnique.mockResolvedValue({ ...order('3'), status: 'DELIVERED' });
    const operationKey = '00000000-0000-4000-8000-000000000009';
    const saved = { id: deliveryId, orderId, status: 'CONFIRMED', lines: [line('1')] };
    tx.deliveryNote.findUnique.mockResolvedValue(saved);
    await expect(
      repository.create(orderId, actorId, {
        operationKey,
        lines: [{ storeId, productId, quantity: '1.000' }],
      }),
    ).resolves.toEqual(saved);
    await expect(
      repository.create(orderId, actorId, { operationKey, lines: [{ storeId, productId, quantity: '2' }] }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(tx.deliveryNote.create).not.toHaveBeenCalled();
    expect(tx.auditLog.create).not.toHaveBeenCalled();
  });

  it('refuse de créer une livraison supérieure au reliquat', async () => {
    tx.salesOrder.findUnique.mockResolvedValue(order('3', [{ status: 'CONFIRMED', lines: [line('2')] }]));
    await expect(
      repository.create(orderId, actorId, {
        lines: [{ storeId, productId, quantity: '2' }],
      }),
    ).rejects.toThrow(ConflictException);
    expect(tx.deliveryNote.create).not.toHaveBeenCalled();
  });

  it('modifie un brouillon sans déclencher de mouvement de stock', async () => {
    const draft = { id: deliveryId, status: 'DRAFT', lines: [line('1')] };
    tx.salesOrder.findUnique.mockResolvedValue(order('3', [draft]));
    tx.deliveryNote.findUniqueOrThrow.mockResolvedValue({ id: deliveryId, orderId, lines: [line('2')] });
    await repository.update(orderId, deliveryId, actorId, {
      lines: [{ storeId, productId, quantity: '2' }],
    });
    expect(tx.deliveryLine.deleteMany).toHaveBeenCalledWith({ where: { deliveryId } });
    expect(tx.deliveryLine.createMany).toHaveBeenCalledWith({
      data: [{ deliveryId, storeId, productId, quantity: new Prisma.Decimal('2') }],
    });
    expect(tx.storeStock.updateMany).not.toHaveBeenCalled();
    expect(tx.stockMovement.create).not.toHaveBeenCalled();
    expect(tx.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ action: 'DELIVERY_UPDATED', entityId: deliveryId }),
    });
  });

  it('refuse de modifier un bon au-delà du reliquat', async () => {
    tx.salesOrder.findUnique.mockResolvedValue(
      order('3', [{ id: deliveryId, status: 'DRAFT', lines: [line('1')] }]),
    );
    await expect(
      repository.update(orderId, deliveryId, actorId, { lines: [{ storeId, productId, quantity: '4' }] }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(tx.deliveryLine.deleteMany).not.toHaveBeenCalled();
    expect(tx.storeStock.updateMany).not.toHaveBeenCalled();
  });

  it('refuse un bon sans lignes avant toute écriture', async () => {
    tx.salesOrder.findUnique.mockResolvedValue(order('3'));
    await expect(repository.create(orderId, actorId, { lines: [] })).rejects.toThrow(ConflictException);
    expect(tx.deliveryNote.create).not.toHaveBeenCalled();
    expect(tx.auditLog.create).not.toHaveBeenCalled();
  });

  it('refuse un produit absent de la commande', async () => {
    tx.salesOrder.findUnique.mockResolvedValue(order('3'));
    await expect(
      repository.create(orderId, actorId, {
        lines: [{ storeId, productId: '00000000-0000-4000-8000-000000000009', quantity: '1' }],
      }),
    ).rejects.toThrow(ConflictException);
    expect(tx.deliveryNote.create).not.toHaveBeenCalled();
  });

  it('journalise la création avec le magasin concerné', async () => {
    tx.salesOrder.findUnique.mockResolvedValue(order('3'));
    tx.deliveryNote.create.mockResolvedValue({ id: deliveryId, lines: [line('1')] });
    await repository.create(orderId, actorId, {
      lines: [{ storeId, productId, quantity: '1' }],
    });
    expect(tx.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: 'DELIVERY_CREATED',
        entityId: deliveryId,
        storeId,
        payload: { orderId, storeIds: [storeId] },
      }),
    });
  });

  it('refuse une livraison sans accès au magasin', async () => {
    tx.salesOrder.findUnique.mockResolvedValue(order('3'));
    tx.userStoreAccess.findMany.mockResolvedValue([]);
    await expect(
      repository.create(orderId, actorId, {
        lines: [{ storeId, productId, quantity: '1' }],
      }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('confirme une livraison partielle et décrémente les réservations', async () => {
    tx.salesOrder.findUnique.mockResolvedValue(
      order('5', [{ id: deliveryId, status: 'DRAFT', lines: [line('2')] }]),
    );
    await repository.confirm(orderId, deliveryId, actorId);
    expect(tx.storeStock.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          quantity: { decrement: new Prisma.Decimal('2') },
          reserved: { decrement: new Prisma.Decimal('2') },
        },
      }),
    );
    expect(tx.stockMovement.create).toHaveBeenCalledTimes(1);
    expect(tx.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: 'DELIVERY_CONFIRMED',
        storeId,
        payload: { orderId, storeIds: [storeId], orderStatus: 'PARTIALLY_DELIVERED' },
      }),
    });
    expect(tx.salesOrder.update).toHaveBeenCalledWith({
      where: { id: orderId },
      data: { status: 'PARTIALLY_DELIVERED' },
    });
  });

  it('termine la commande lorsque tout est livré', async () => {
    tx.salesOrder.findUnique.mockResolvedValue(
      order('5', [
        { id: deliveryId, status: 'DRAFT', lines: [line('3')] },
        { id: 'other', status: 'CONFIRMED', lines: [line('2')] },
      ]),
    );
    await repository.confirm(orderId, deliveryId, actorId);
    expect(tx.salesOrder.update).toHaveBeenCalledWith({
      where: { id: orderId },
      data: { status: 'DELIVERED' },
    });
  });

  it('regroupe les lignes identiques en un seul mouvement de stock', async () => {
    tx.salesOrder.findUnique.mockResolvedValue(
      order('5', [{ id: deliveryId, status: 'DRAFT', lines: [line('1'), line('2')] }]),
    );
    await repository.confirm(orderId, deliveryId, actorId);
    expect(tx.storeStock.updateMany).toHaveBeenCalledTimes(1);
    expect(tx.stockMovement.create).toHaveBeenCalledTimes(1);
    expect(tx.storeStock.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          quantity: { decrement: new Prisma.Decimal('3') },
          reserved: { decrement: new Prisma.Decimal('3') },
        },
      }),
    );
  });

  it('refuse la confirmation d’un bon sans lignes et ne touche pas au stock', async () => {
    tx.salesOrder.findUnique.mockResolvedValue(order('5', [{ id: deliveryId, status: 'DRAFT', lines: [] }]));
    await expect(repository.confirm(orderId, deliveryId, actorId)).rejects.toThrow(ConflictException);
    expect(tx.storeStock.updateMany).not.toHaveBeenCalled();
    expect(tx.deliveryNote.update).not.toHaveBeenCalled();
  });

  it('refuse une double confirmation du même bon', async () => {
    tx.salesOrder.findUnique.mockResolvedValue(
      order('5', [{ id: deliveryId, status: 'CONFIRMED', lines: [line('2')] }]),
    );
    await expect(repository.confirm(orderId, deliveryId, actorId)).rejects.toThrow(ConflictException);
    expect(tx.storeStock.updateMany).not.toHaveBeenCalled();
  });

  it('ne débite pas le stock en cas de réservation insuffisante', async () => {
    tx.salesOrder.findUnique.mockResolvedValue(
      order('5', [{ id: deliveryId, status: 'DRAFT', lines: [line('2')] }]),
    );
    tx.storeStock.updateMany.mockResolvedValue({ count: 0 });
    await expect(repository.confirm(orderId, deliveryId, actorId)).rejects.toThrow(ConflictException);
    expect(tx.stockMovement.create).not.toHaveBeenCalled();
    expect(tx.deliveryNote.update).not.toHaveBeenCalled();
  });
});
