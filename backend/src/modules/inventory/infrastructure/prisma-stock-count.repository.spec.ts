import { ConflictException, ForbiddenException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { PrismaStockCountRepository } from './prisma-stock-count.repository';

describe('PrismaStockCountRepository', () => {
  const tx = {
    $executeRaw: jest.fn(),
    $queryRaw: jest.fn(),
    store: { findUnique: jest.fn() },
    user: { findUnique: jest.fn() },
    userStoreAccess: { findFirst: jest.fn() },
    inventorySession: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn(),
      updateMany: jest.fn(),
      findUniqueOrThrow: jest.fn(),
    },
    inventoryLine: { count: jest.fn(), findMany: jest.fn(), update: jest.fn() },
    storeStock: { findMany: jest.fn(), findUnique: jest.fn(), updateMany: jest.fn() },
    stockMovement: { create: jest.fn(), createMany: jest.fn() },
    auditLog: { create: jest.fn() },
  };
  const prisma = {
    $transaction: jest.fn(),
  };
  const repository = new PrismaStockCountRepository(prisma as unknown as PrismaService);

  beforeEach(() => {
    jest.resetAllMocks();
    prisma.$transaction.mockImplementation((callback: (client: typeof tx) => Promise<unknown>) =>
      callback(tx),
    );
    tx.auditLog.create.mockResolvedValue({});
    tx.$queryRaw.mockResolvedValue([{ expectedValue: '0', countedValue: '0', unpricedLines: 0 }]);
    tx.store.findUnique.mockResolvedValue({ status: 'ACTIVE' });
    tx.user.findUnique.mockResolvedValue({ status: 'ACTIVE', roles: [{ roleId: 'admin' }] });
    tx.userStoreAccess.findFirst.mockResolvedValue(null);
    tx.storeStock.findMany.mockResolvedValue([
      {
        productId: 'product-id',
        quantity: new Prisma.Decimal('5'),
        reserved: new Prisma.Decimal('0'),
        physicalRevision: 0,
      },
    ]);
    tx.$executeRaw.mockResolvedValue(1);
    tx.stockMovement.createMany.mockResolvedValue({ count: 1 });
    tx.inventoryLine.count.mockResolvedValue(0);
    tx.inventoryLine.findMany.mockImplementation((args: { where: { productId?: { in?: string[] } } }) =>
      Promise.resolve(
        (args.where.productId?.in ?? []).map((productId) => ({ productId, counted: null, reason: null })),
      ),
    );
  });

  it('refuse un utilisateur sans accès au magasin', async () => {
    tx.user.findUnique.mockResolvedValue({ status: 'ACTIVE', roles: [] });
    await expect(repository.start('store-id', 'actor-id')).rejects.toThrow(ForbiddenException);
    expect(tx.inventorySession.create).not.toHaveBeenCalled();
  });

  it('annule une session ouverte sans modifier le stock', async () => {
    tx.inventorySession.findUnique.mockResolvedValue({
      id: 'session-id',
      storeId: 'store-id',
      status: 'DRAFT',
      lines: [],
    });
    tx.inventorySession.updateMany.mockResolvedValue({ count: 1 });
    tx.inventorySession.findUniqueOrThrow.mockResolvedValue({
      id: 'session-id',
      status: 'CANCELLED',
      lines: [],
    });
    await expect(repository.cancel('session-id', 'actor-id')).resolves.toMatchObject({
      status: 'CANCELLED',
    });
    expect(tx.$executeRaw).not.toHaveBeenCalled();
    expect(tx.stockMovement.createMany).not.toHaveBeenCalled();
    expect(tx.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ action: 'INVENTORY_CANCELLED' }),
    });
  });

  it('refuse d’annuler un inventaire validé', async () => {
    tx.inventorySession.findUnique.mockResolvedValue({
      id: 'session-id',
      storeId: 'store-id',
      status: 'VALIDATED',
      lines: [],
    });
    await expect(repository.cancel('session-id', 'actor-id')).rejects.toThrow(ConflictException);
  });

  it('refuse une deuxième session ouverte', async () => {
    tx.inventorySession.findFirst.mockResolvedValue({ id: 'existing' });
    await expect(repository.start('store-id', 'actor-id')).rejects.toThrow(ConflictException);
  });

  it('refuse de valider une session sans comptage complet', async () => {
    tx.inventorySession.findUnique.mockResolvedValue({
      id: 'session-id',
      storeId: 'store-id',
      status: 'DRAFT',
      lines: [{ productId: 'product-id', counted: null, expected: new Prisma.Decimal(5) }],
    });
    await expect(repository.validate('session-id', 'actor-id')).rejects.toThrow(ConflictException);
    expect(tx.stockMovement.createMany).not.toHaveBeenCalled();
  });

  it('refuse de régulariser un stock modifié après ouverture', async () => {
    tx.inventorySession.findUnique.mockResolvedValue({
      id: 'session-id',
      storeId: 'store-id',
      status: 'DRAFT',
      lines: [
        {
          productId: 'product-id',
          expectedStockRevision: 0,
          counted: new Prisma.Decimal(3),
          expected: new Prisma.Decimal(5),
          reason: 'Comptage',
        },
      ],
    });
    tx.storeStock.findMany.mockResolvedValue([
      {
        productId: 'product-id',
        physicalRevision: 0,
        quantity: new Prisma.Decimal(6),
        reserved: new Prisma.Decimal(0),
      },
    ]);
    await expect(repository.validate('session-id', 'actor-id')).rejects.toThrow(ConflictException);
    expect(tx.$executeRaw).not.toHaveBeenCalled();
  });
  it('refuse des mouvements compensés depuis l’ouverture malgré un solde identique', async () => {
    tx.inventorySession.findUnique.mockResolvedValue({
      id: 'session-id',
      storeId: 'store-id',
      status: 'DRAFT',
      lines: [
        {
          productId: 'product-id',
          expectedStockRevision: 0,
          expected: new Prisma.Decimal(5),
          counted: new Prisma.Decimal(5),
        },
      ],
    });
    tx.storeStock.findMany.mockResolvedValue([
      {
        productId: 'product-id',
        physicalRevision: 2,
        quantity: new Prisma.Decimal(5),
        reserved: new Prisma.Decimal(0),
      },
    ]);
    await expect(repository.validate('session-id', 'actor-id')).rejects.toThrow(ConflictException);
    expect(tx.$executeRaw).not.toHaveBeenCalled();
  });

  it('refuse un inventaire dont le périmètre a changé', async () => {
    tx.inventorySession.findUnique.mockResolvedValue({
      id: 'session-id',
      storeId: 'store-id',
      status: 'DRAFT',
      lines: [
        {
          productId: 'product-id',
          expectedStockRevision: 0,
          expected: new Prisma.Decimal(5),
          counted: new Prisma.Decimal(5),
        },
      ],
    });
    tx.storeStock.findMany.mockResolvedValue([{ productId: 'product-id' }, { productId: 'new-product' }]);
    await expect(repository.validate('session-id', 'actor-id')).rejects.toThrow(ConflictException);
    expect(tx.$executeRaw).not.toHaveBeenCalled();
  });

  it('régularise un écart positif et journalise le mouvement', async () => {
    tx.inventorySession.findUnique.mockResolvedValue({
      id: 'session-id',
      storeId: 'store-id',
      status: 'DRAFT',
      lines: [
        {
          productId: 'product-id',
          expectedStockRevision: 0,
          counted: new Prisma.Decimal('8.500'),
          expected: new Prisma.Decimal('5.000'),
          reason: 'Recomptage',
        },
      ],
    });
    tx.storeStock.findUnique.mockResolvedValue({
      physicalRevision: 0,
      quantity: new Prisma.Decimal('5.000'),
      reserved: new Prisma.Decimal('2.000'),
    });
    tx.inventorySession.updateMany.mockResolvedValue({ count: 1 });
    tx.inventorySession.findUniqueOrThrow.mockResolvedValue({ status: 'VALIDATED' });
    await expect(repository.validate('session-id', 'actor-id')).resolves.toMatchObject({
      status: 'VALIDATED',
    });
    expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
    expect(tx.stockMovement.createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          operationKey: 'inventory:session-id:product-id',
          referenceType: 'INVENTORY_SESSION',
          actorId: 'actor-id',
          quantity: new Prisma.Decimal('3.500'),
        }),
      ],
    });
  });

  it('annule toutes les écritures si le stock change au moment de la validation groupée', async () => {
    tx.inventorySession.findUnique.mockResolvedValue({
      id: 'session-id',
      storeId: 'store-id',
      status: 'DRAFT',
      lines: [
        {
          productId: 'product-id',
          expectedStockRevision: 0,
          counted: new Prisma.Decimal('8'),
          expected: new Prisma.Decimal('5'),
        },
      ],
    });
    tx.$executeRaw.mockResolvedValue(0);

    await expect(repository.validate('session-id', 'actor-id')).rejects.toThrow(ConflictException);

    expect(tx.stockMovement.createMany).not.toHaveBeenCalled();
    expect(tx.inventorySession.updateMany).not.toHaveBeenCalled();
  });

  it('refuse une régularisation inférieure aux réservations', async () => {
    tx.inventorySession.findUnique.mockResolvedValue({
      id: 'session-id',
      storeId: 'store-id',
      status: 'DRAFT',
      lines: [
        {
          productId: 'product-id',
          expectedStockRevision: 0,
          counted: new Prisma.Decimal('1'),
          expected: new Prisma.Decimal('5'),
        },
      ],
    });
    tx.storeStock.findMany.mockResolvedValue([
      {
        productId: 'product-id',
        physicalRevision: 0,
        quantity: new Prisma.Decimal('5'),
        reserved: new Prisma.Decimal('2'),
      },
    ]);
    await expect(repository.validate('session-id', 'actor-id')).rejects.toThrow(ConflictException);
    expect(tx.$executeRaw).not.toHaveBeenCalled();
    expect(tx.stockMovement.createMany).not.toHaveBeenCalled();
  });

  it('ne crée pas de mouvement lorsque le stock compté est exact', async () => {
    tx.inventorySession.findUnique.mockResolvedValue({
      id: 'session-id',
      storeId: 'store-id',
      status: 'DRAFT',
      lines: [
        {
          productId: 'product-id',
          expectedStockRevision: 0,
          counted: new Prisma.Decimal('5'),
          expected: new Prisma.Decimal('5'),
        },
      ],
    });
    tx.storeStock.findUnique.mockResolvedValue({
      physicalRevision: 0,
      quantity: new Prisma.Decimal('5'),
      reserved: new Prisma.Decimal('0'),
    });
    tx.inventorySession.updateMany.mockResolvedValue({ count: 1 });
    tx.inventorySession.findUniqueOrThrow.mockResolvedValue({ status: 'VALIDATED' });
    await repository.validate('session-id', 'actor-id');
    expect(tx.$executeRaw).not.toHaveBeenCalled();
    expect(tx.stockMovement.createMany).not.toHaveBeenCalled();
  });
  it('refuse une session dans un magasin inactif', async () => {
    tx.store.findUnique.mockResolvedValue({ status: 'INACTIVE' });
    await expect(repository.start('store-id', 'actor-id')).rejects.toThrow(ConflictException);
    expect(tx.inventorySession.create).not.toHaveBeenCalled();
  });

  it('refuse une session à un utilisateur inactif', async () => {
    tx.user.findUnique.mockResolvedValue({
      status: 'INACTIVE',
      roles: [{ roleId: 'admin' }],
    });
    await expect(repository.start('store-id', 'actor-id')).rejects.toThrow(ForbiddenException);
    expect(tx.inventorySession.create).not.toHaveBeenCalled();
  });

  it('autorise le magasinier affecté au magasin', async () => {
    tx.user.findUnique.mockResolvedValue({ status: 'ACTIVE', roles: [] });
    tx.userStoreAccess.findFirst.mockResolvedValue({ id: 'access-id' });
    tx.inventorySession.findFirst.mockResolvedValue(null);
    tx.inventorySession.create.mockResolvedValue({
      id: 'session-id',
      status: 'DRAFT',
    });
    tx.$executeRaw.mockResolvedValue(1);
    await expect(repository.start('store-id', 'actor-id')).resolves.toMatchObject({
      status: 'DRAFT',
    });
    expect(tx.inventorySession.create).toHaveBeenCalledTimes(1);
    expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
    expect(tx.storeStock.findMany).not.toHaveBeenCalled();
    expect(tx.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: 'INVENTORY_STARTED',
        actorId: 'actor-id',
        payload: { lineCount: 1 },
      }),
    });
    expect(prisma.$transaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      maxWait: 10000,
      timeout: 30000,
    });
  });

  it('annule la création si aucun produit actif n’a de ligne de stock', async () => {
    tx.inventorySession.findFirst.mockResolvedValue(null);
    tx.inventorySession.create.mockResolvedValue({ id: 'session-id', status: 'DRAFT' });
    tx.$executeRaw.mockResolvedValue(0);

    await expect(repository.start('store-id', 'actor-id')).rejects.toThrow(ConflictException);

    expect(tx.auditLog.create).not.toHaveBeenCalled();
  });

  it('retourne uniquement la page demandée des lignes d’inventaire', async () => {
    tx.inventorySession.findUnique.mockResolvedValue({
      id: 'session-id',
      storeId: 'store-id',
      status: 'DRAFT',
      startedAt: new Date('2026-12-01T00:00:00Z'),
      validatedAt: null,
    });
    tx.inventoryLine.count.mockResolvedValueOnce(45).mockResolvedValueOnce(12);
    tx.inventoryLine.findMany.mockResolvedValue([{ productId: 'product-id' }]);

    await expect(repository.get('session-id', 'actor-id', { page: 2, limit: 20 })).resolves.toMatchObject({
      totalLines: 45,
      countedLines: 12,
      lines: [{ productId: 'product-id' }],
      pagination: { page: 2, limit: 20, total: 45, pages: 3 },
    });
    expect(tx.inventoryLine.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { sessionId: 'session-id' }, skip: 20, take: 20 }),
    );
  });

  it('fige le CMP et calcule les valeurs d’inventaire au centime', async () => {
    tx.inventorySession.findUnique.mockResolvedValue({
      id: 'session-id',
      storeId: 'store-id',
      status: 'DRAFT',
      startedAt: new Date('2026-12-01T00:00:00Z'),
      validatedAt: null,
    });
    tx.inventoryLine.count.mockResolvedValueOnce(1).mockResolvedValueOnce(1);
    tx.inventoryLine.findMany.mockResolvedValue([
      {
        productId: 'product-id',
        expected: new Prisma.Decimal('3'),
        unitCost: new Prisma.Decimal('123.456789'),
        costSource: 'CURRENT_CMP',
        costEffectiveAt: new Date('2026-12-01T00:00:00Z'),
        counted: new Prisma.Decimal('2'),
        product: { name: 'Panneau', sku: 'PV', unit: 'PIECE' },
      },
    ]);
    tx.$queryRaw.mockResolvedValue([{ expectedValue: '370.37', countedValue: '246.91', unpricedLines: 0 }]);

    await expect(repository.get('session-id', 'actor-id')).resolves.toMatchObject({
      valuation: { expectedValue: '370.37', countedValue: '246.91', unpricedLines: 0 },
      lines: [{ expectedValue: '370.37', countedValue: '246.91', costSource: 'CURRENT_CMP' }],
    });
  });

  it('refuse une quantité négative avant de modifier une ligne', async () => {
    tx.inventorySession.findUnique.mockResolvedValue({
      id: 'session-id',
      storeId: 'store-id',
      status: 'DRAFT',
      lines: [{ productId: 'product-id' }],
    });
    await expect(
      repository.record('session-id', 'actor-id', [{ productId: 'product-id', counted: '-1' }]),
    ).rejects.toThrow(ConflictException);
    expect(tx.inventoryLine.update).not.toHaveBeenCalled();
  });

  it('refuse les lignes dupliquées avant toute écriture', async () => {
    tx.inventorySession.findUnique.mockResolvedValue({
      id: 'session-id',
      storeId: 'store-id',
      status: 'DRAFT',
      lines: [{ productId: 'product-id' }],
    });
    await expect(
      repository.record('session-id', 'actor-id', [
        { productId: 'product-id', counted: '2' },
        { productId: 'product-id', counted: '3' },
      ]),
    ).rejects.toThrow(ConflictException);
    expect(tx.inventoryLine.update).not.toHaveBeenCalled();
  });

  it('refuse une validation avec un comptage négatif sans toucher au stock', async () => {
    tx.inventorySession.findUnique.mockResolvedValue({
      id: 'session-id',
      storeId: 'store-id',
      status: 'DRAFT',
      lines: [
        {
          productId: 'product-id',
          expectedStockRevision: 0,
          counted: new Prisma.Decimal('-1'),
          expected: new Prisma.Decimal('5'),
        },
      ],
    });
    tx.storeStock.findUnique.mockResolvedValue({
      physicalRevision: 0,
      quantity: new Prisma.Decimal('5'),
      reserved: new Prisma.Decimal('0'),
    });
    await expect(repository.validate('session-id', 'actor-id')).rejects.toThrow(ConflictException);
    expect(tx.$executeRaw).not.toHaveBeenCalled();
    expect(tx.stockMovement.createMany).not.toHaveBeenCalled();
  });

  it('refuse de modifier le comptage après validation', async () => {
    tx.inventorySession.findUnique.mockResolvedValue({
      id: 'session-id',
      storeId: 'store-id',
      status: 'VALIDATED',
      lines: [{ productId: 'product-id' }],
    });
    await expect(
      repository.record('session-id', 'actor-id', [{ productId: 'product-id', counted: '3' }]),
    ).rejects.toThrow(ConflictException);
    expect(tx.inventoryLine.update).not.toHaveBeenCalled();
  });

  it('refuse une validation concurrente lorsque le statut a changé', async () => {
    tx.inventorySession.findUnique.mockResolvedValue({
      id: 'session-id',
      storeId: 'store-id',
      status: 'DRAFT',
      lines: [
        {
          productId: 'product-id',
          expectedStockRevision: 0,
          counted: new Prisma.Decimal('5'),
          expected: new Prisma.Decimal('5'),
        },
      ],
    });
    tx.storeStock.findUnique.mockResolvedValue({
      physicalRevision: 0,
      quantity: new Prisma.Decimal('5'),
      reserved: new Prisma.Decimal('0'),
    });
    tx.inventorySession.updateMany.mockResolvedValue({ count: 0 });
    await expect(repository.validate('session-id', 'actor-id')).rejects.toThrow(ConflictException);
    expect(tx.stockMovement.createMany).not.toHaveBeenCalled();
  });

  it('refuse une ligne invalide avant même de modifier une ligne valide du lot', async () => {
    tx.inventorySession.findUnique.mockResolvedValue({
      id: 'session-id',
      storeId: 'store-id',
      status: 'DRAFT',
      lines: [{ productId: 'a' }, { productId: 'b' }],
    });
    await expect(
      repository.record('session-id', 'actor-id', [
        { productId: 'a', counted: '2' },
        { productId: 'b', counted: '0.0001' },
      ]),
    ).rejects.toThrow(ConflictException);
    expect(tx.inventoryLine.update).not.toHaveBeenCalled();
    expect(tx.auditLog.create).not.toHaveBeenCalled();
  });

  it('journalise les anciennes et nouvelles valeurs de comptage', async () => {
    tx.inventorySession.findUnique.mockResolvedValue({
      id: 'session-id',
      storeId: 'store-id',
      status: 'DRAFT',
      lines: [{ productId: 'a', counted: new Prisma.Decimal('2'), reason: 'Ancien motif' }],
    });
    tx.inventoryLine.findMany.mockResolvedValue([
      { productId: 'a', counted: new Prisma.Decimal('2'), reason: 'Ancien motif' },
    ]);
    tx.inventorySession.findUniqueOrThrow.mockResolvedValue({ id: 'session-id' });
    await repository.record('session-id', 'actor-id', [
      { productId: 'a', counted: '3.125', reason: 'Recomptage' },
    ]);
    expect(tx.auditLog.create).toHaveBeenCalledWith({
      data: {
        actorId: 'actor-id',
        action: 'INVENTORY_COUNT_RECORDED',
        entityType: 'InventorySession',
        entityId: 'session-id',
        storeId: 'store-id',
        payload: {
          lines: [
            {
              productId: 'a',
              previous: '2.000',
              previousReason: 'Ancien motif',
              counted: '3.125',
              reason: 'Recomptage',
            },
          ],
        },
      },
    });
  });
});
