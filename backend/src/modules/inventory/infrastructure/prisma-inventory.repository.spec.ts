import { ConflictException, ForbiddenException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { PrismaInventoryRepository } from './prisma-inventory.repository';

describe('Protection des ajustements manuels', () => {
  const tx = {
    store: { findUnique: jest.fn() },
    product: { findUnique: jest.fn() },
    user: { findUnique: jest.fn() },
    userStoreAccess: { findFirst: jest.fn() },
    $queryRaw: jest.fn(),
    storeStock: {
      aggregate: jest.fn(),
      count: jest.fn(),
      findMany: jest.fn(),
      upsert: jest.fn(),
      findUnique: jest.fn(),
      findUniqueOrThrow: jest.fn(),
      updateMany: jest.fn(),
    },
    stockMovement: { findUnique: jest.fn(), create: jest.fn(), findMany: jest.fn(), count: jest.fn() },
    auditLog: { create: jest.fn() },
  };
  const transaction = jest.fn((work: (client: typeof tx) => Promise<unknown>) => work(tx));
  const repository = new PrismaInventoryRepository({
    store: tx.store,
    user: tx.user,
    userStoreAccess: tx.userStoreAccess,
    $queryRaw: tx.$queryRaw,
    $transaction: transaction,
  } as unknown as PrismaService);
  const input = {
    storeId: 'store',
    productId: 'product',
    actorId: 'actor',
    operationKey: 'key',
    direction: 'IN' as const,
    quantity: '1',
    reason: 'Correction stock',
  };

  beforeEach(() => {
    jest.clearAllMocks();
    tx.store.findUnique.mockResolvedValue({ status: 'ACTIVE' });
    tx.product.findUnique.mockResolvedValue({ active: true });
    tx.user.findUnique.mockResolvedValue({ status: 'ACTIVE', roles: [] });
    tx.userStoreAccess.findFirst.mockResolvedValue({ id: 'access' });
    tx.stockMovement.findUnique.mockResolvedValue(null);
  });

  it.each(['-1', '0', '0.0001', '1.5', 'NaN', '1e3', '1000000000000000'])(
    'refuse une quantité invalide avant transaction : %s',
    async (quantity) => {
      await expect(repository.adjust({ ...input, quantity })).rejects.toThrow(ConflictException);
      expect(transaction).not.toHaveBeenCalled();
    },
  );

  it.each([null, 'other-actor'])('refuse une clé sans propriétaire correspondant : %s', async (actorId) => {
    tx.stockMovement.findUnique.mockResolvedValue({
      ...input,
      actorId,
      type: 'INVENTORY_ADJUSTMENT',
      referenceType: 'MANUAL_ADJUSTMENT',
      quantity: new Prisma.Decimal('1'),
    });
    await expect(repository.adjust(input)).rejects.toThrow(ConflictException);
    expect(tx.storeStock.upsert).not.toHaveBeenCalled();
    expect(tx.stockMovement.create).not.toHaveBeenCalled();
  });

  it('enregistre atomiquement le stock, le mouvement et la trace avec une durée adaptée', async () => {
    tx.storeStock.findUniqueOrThrow.mockResolvedValue({
      quantity: new Prisma.Decimal('1'),
      reserved: new Prisma.Decimal('0'),
    });
    tx.storeStock.updateMany.mockResolvedValue({ count: 1 });
    tx.stockMovement.create.mockResolvedValue({ id: 'movement-id' });
    tx.auditLog.create.mockResolvedValue({ id: 'audit-id' });

    await expect(
      repository.adjust({ ...input, operationKey: '123e4567-e89b-42d3-a456-426614174000' }),
    ).resolves.toEqual({
      storeId: input.storeId,
      productId: input.productId,
      quantity: '1.000',
      reserved: '0.000',
      available: '1.000',
    });

    expect(tx.stockMovement.create).toHaveBeenCalledTimes(1);
    expect(tx.auditLog.create).toHaveBeenCalledTimes(1);
    expect(transaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      maxWait: 10000,
      timeout: 30000,
    });
  });

  it('autorise une sortie égale au stock libre même si une partie du stock est réservée', async () => {
    tx.storeStock.findUniqueOrThrow
      .mockResolvedValueOnce({ quantity: new Prisma.Decimal('20'), reserved: new Prisma.Decimal('5') })
      .mockResolvedValueOnce({ quantity: new Prisma.Decimal('5'), reserved: new Prisma.Decimal('5') });
    tx.storeStock.updateMany.mockResolvedValue({ count: 1 });
    tx.stockMovement.create.mockResolvedValue({ id: 'movement-id' });
    tx.auditLog.create.mockResolvedValue({ id: 'audit-id' });

    await expect(repository.adjust({ ...input, direction: 'OUT', quantity: '15' })).resolves.toMatchObject({
      quantity: '5.000',
      reserved: '5.000',
      available: '0.000',
    });

    expect(tx.storeStock.updateMany).toHaveBeenCalledWith({
      where: {
        storeId: input.storeId,
        productId: input.productId,
        quantity: new Prisma.Decimal('20'),
        reserved: new Prisma.Decimal('5'),
      },
      data: { quantity: { increment: new Prisma.Decimal('-15') } },
    });
    expect(tx.stockMovement.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ quantity: new Prisma.Decimal('-15') }),
    });
  });

  it('refuse une sortie qui toucherait le stock réservé', async () => {
    tx.storeStock.findUniqueOrThrow.mockResolvedValue({
      quantity: new Prisma.Decimal('20'),
      reserved: new Prisma.Decimal('5'),
    });

    await expect(repository.adjust({ ...input, direction: 'OUT', quantity: '16' })).rejects.toThrow(
      'Stock disponible insuffisant : 15.000 disponible(s).',
    );

    expect(tx.storeStock.updateMany).not.toHaveBeenCalled();
    expect(tx.stockMovement.create).not.toHaveBeenCalled();
    expect(tx.auditLog.create).not.toHaveBeenCalled();
  });

  it('limite la recherche de mouvements au magasin autorisé', async () => {
    tx.stockMovement.count.mockResolvedValue(1);
    tx.stockMovement.findMany.mockResolvedValue([
      {
        id: 'm',
        storeId: 'store',
        productId: 'product',
        type: 'INVENTORY_ADJUSTMENT',
        quantity: new Prisma.Decimal('-1.25'),
        referenceType: 'MANUAL_ADJUSTMENT',
        reason: 'Correction',
        createdAt: new Date('2026-01-01'),
        product: { name: 'Panneau', sku: 'PV', unit: 'PIECE' },
      },
    ]);
    const result = await repository.movements('store', 'actor', { page: 1, limit: 10 });
    expect(result.items[0]).toMatchObject({ quantity: '-1.250', sku: 'PV' });
    expect(tx.stockMovement.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { storeId: 'store' }, skip: 0, take: 10 }),
    );
  });

  it('ne consulte aucun mouvement si le magasin est interdit', async () => {
    tx.userStoreAccess.findFirst.mockResolvedValue(null);
    await expect(repository.movements('store', 'actor', {})).rejects.toThrow(ForbiddenException);
    expect(tx.stockMovement.findMany).not.toHaveBeenCalled();
  });

  it('calcule les indicateurs du stock en agrégat sans charger toutes les références', async () => {
    tx.$queryRaw.mockResolvedValueOnce([
      {
        products: 3,
        reservedProducts: 2,
        outOfStock: 1,
        totalQuantity: new Prisma.Decimal('15.625'),
        totalReserved: new Prisma.Decimal('3.375'),
      },
    ]);

    await expect(repository.stockSummary('store', 'actor')).resolves.toEqual({
      storeId: 'store',
      products: 3,
      reservedProducts: 2,
      outOfStock: 1,
      totalQuantity: '15.625',
      totalReserved: '3.375',
      totalAvailable: '12.250',
    });
    expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
    expect(tx.storeStock.findMany).not.toHaveBeenCalled();
  });

  it('pagine les alertes et calcule leur résumé dans la base', async () => {
    tx.$queryRaw.mockResolvedValueOnce([{ total: 41, criticalCount: 9 }]).mockResolvedValueOnce([
      {
        productId: 'product-id',
        sku: 'PV-01',
        name: 'Panneau solaire',
        unit: 'PIECE',
        available: new Prisma.Decimal('0'),
      },
    ]);

    await expect(
      repository.stockAlerts('store', 'actor', '5', { page: 2, limit: 20 }),
    ).resolves.toMatchObject({
      items: [{ storeId: 'store', productId: 'product-id', available: '0.000' }],
      pagination: { page: 2, limit: 20, total: 41, pages: 3 },
      criticalCount: 9,
    });
    expect(tx.$queryRaw).toHaveBeenCalledTimes(2);
    expect(tx.storeStock.findMany).not.toHaveBeenCalled();
  });

  it('refuse l’accès avant de révéler un produit introuvable', async () => {
    tx.userStoreAccess.findFirst.mockResolvedValue(null);
    tx.product.findUnique.mockResolvedValue(null);
    await expect(repository.getBalance('store', 'product', 'actor')).rejects.toThrow(ForbiddenException);
    expect(tx.storeStock.findUnique).not.toHaveBeenCalled();
  });
});
