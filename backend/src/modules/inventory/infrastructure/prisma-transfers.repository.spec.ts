import { ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { PrismaTransfersRepository } from './prisma-transfers.repository';

describe('PrismaTransfersRepository receipt validation', () => {
  const transfer = {
    id: 'transfer-id',
    originId: 'origin',
    destinationId: 'destination',
    status: 'SHIPPED',
    lines: [
      {
        id: 'line-id',
        productId: 'product-id',
        quantity: new Prisma.Decimal(5),
        receivedQuantity: new Prisma.Decimal(0),
        damagedQuantity: new Prisma.Decimal(0),
        missingQuantity: new Prisma.Decimal(0),
      },
    ],
  };

  it.each([
    { received: '-1', damaged: '0', missing: '0' },
    { received: '0', damaged: '-1', missing: '0' },
    { received: '0', damaged: '0', missing: '-1' },
    { received: 'NaN', damaged: '0', missing: '0' },
    { received: '0.0001', damaged: '0', missing: '0' },
    { received: '0', damaged: '0', missing: '0' },
  ])('refuse les quantités invalides sans toucher au stock (%j)', async (quantities) => {
    const tx = {
      $queryRaw: jest.fn(),
      stockTransfer: { findUnique: jest.fn().mockResolvedValue(transfer), update: jest.fn() },
      user: { findUnique: jest.fn().mockResolvedValue({ status: 'ACTIVE', roles: [] }) },
      store: { findUnique: jest.fn().mockResolvedValue({ status: 'ACTIVE' }) },
      userStoreAccess: { findUnique: jest.fn().mockResolvedValue({ userId: 'actor' }) },
      stockTransferEvent: { findUnique: jest.fn().mockResolvedValue(null), create: jest.fn() },
      storeStock: { upsert: jest.fn() },
      stockMovement: { create: jest.fn() },
      stockTransferLine: { update: jest.fn() },
    };
    const repository = new PrismaTransfersRepository({
      $transaction: jest.fn((callback: (client: typeof tx) => Promise<unknown>) => callback(tx)),
    } as unknown as PrismaService);
    await expect(
      repository.receive({
        id: 'transfer-id',
        actorId: 'actor',
        operationKey: 'unique-key',
        finalize: false,
        lines: [{ lineId: 'line-id', ...quantities }],
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(tx.storeStock.upsert).not.toHaveBeenCalled();
    expect(tx.stockMovement.create).not.toHaveBeenCalled();
    expect(tx.stockTransferLine.update).not.toHaveBeenCalled();
    expect(tx.stockTransferEvent.create).not.toHaveBeenCalled();
  });

  function fixture(overrides: Partial<typeof transfer> = {}) {
    const tx = {
      $queryRaw: jest.fn(),
      stockTransfer: {
        findUnique: jest.fn().mockResolvedValue({ ...transfer, ...overrides }),
        update: jest.fn(),
      },
      user: { findUnique: jest.fn().mockResolvedValue({ status: 'ACTIVE', roles: [] }) },
      store: { findUnique: jest.fn().mockResolvedValue({ status: 'ACTIVE' }) },
      userStoreAccess: { findUnique: jest.fn().mockResolvedValue({ userId: 'actor' }) },
      stockTransferEvent: { findUnique: jest.fn().mockResolvedValue(null), create: jest.fn() },
      storeStock: { upsert: jest.fn() },
      stockMovement: { create: jest.fn() },
      stockTransferLine: { update: jest.fn() },
    };
    const repository = new PrismaTransfersRepository({
      $transaction: jest.fn((work: (client: typeof tx) => Promise<unknown>) => work(tx)),
    } as unknown as PrismaService);
    return { tx, repository };
  }

  const receiptLine = { lineId: 'line-id', received: '3', damaged: '0', missing: '0' };
  const input = {
    id: 'transfer-id',
    actorId: 'actor',
    operationKey: 'unique-key',
    finalize: false,
    lines: [receiptLine],
  };

  it('refuse les lignes dupliquées même sans passer par le service', async () => {
    const { tx, repository } = fixture();
    await expect(repository.receive({ ...input, lines: [receiptLine, receiptLine] })).rejects.toThrow(
      ConflictException,
    );
    expect(tx.storeStock.upsert).not.toHaveBeenCalled();
    expect(tx.stockTransferLine.update).not.toHaveBeenCalled();
  });

  it.each(['-1', '6'])('refuse un cumul historique invalide : %s', async (quantity) => {
    const { tx, repository } = fixture({
      lines: [{ ...transfer.lines[0], receivedQuantity: new Prisma.Decimal(quantity) }],
    });
    await expect(repository.receive(input)).rejects.toThrow(ConflictException);
    expect(tx.storeStock.upsert).not.toHaveBeenCalled();
    expect(tx.stockTransferLine.update).not.toHaveBeenCalled();
  });

  it('rejoue une réception identique malgré l’ordre des clés JSONB', async () => {
    const { tx, repository } = fixture();
    tx.stockTransferEvent.findUnique.mockResolvedValue({
      transferId: input.id,
      action: 'RECEIPT',
      actorId: input.actorId,
      payload: { finalize: false, lines: [{ missing: '0', damaged: '0', received: '3', lineId: 'line-id' }] },
    });
    await expect(repository.receive(input)).resolves.toMatchObject({ id: input.id });
    expect(tx.storeStock.upsert).not.toHaveBeenCalled();
  });

  it('refuse une clé de réception appartenant à un autre acteur', async () => {
    const { tx, repository } = fixture();
    tx.stockTransferEvent.findUnique.mockResolvedValue({
      transferId: input.id,
      action: 'RECEIPT',
      actorId: 'other-actor',
      payload: { lines: input.lines, finalize: false },
    });
    await expect(repository.receive(input)).rejects.toThrow(ConflictException);
    expect(tx.storeStock.upsert).not.toHaveBeenCalled();
  });

  it('refuse l’expédition de lignes historiques négatives', async () => {
    const { tx, repository } = fixture({
      status: 'APPROVED',
      lines: [{ ...transfer.lines[0], quantity: new Prisma.Decimal(-1) }],
    });
    await expect(repository.ship(input.id, input.actorId)).rejects.toThrow(ConflictException);
    expect(tx.storeStock.upsert).not.toHaveBeenCalled();
    expect(tx.stockMovement.create).not.toHaveBeenCalled();
  });
});

describe('PrismaTransfersRepository transfer detail pagination', () => {
  it('limite les événements au lot demandé et retourne le compteur complet', async () => {
    const transfer = {
      id: 'transfer-id',
      originId: 'origin',
      destinationId: 'destination',
      lines: [],
      origin: { name: 'Dakar', status: 'ACTIVE' },
      destination: { name: 'Thiès', status: 'ACTIVE' },
    };
    const events = [{ id: 'event-id', action: 'RECEIPT', createdAt: new Date('2026-12-03T10:00:00Z') }];
    const tx = {
      $queryRaw: jest.fn(),
      stockTransfer: { findFirst: jest.fn().mockResolvedValue(transfer) },
      stockTransferEvent: {
        count: jest.fn().mockResolvedValue(45),
        findMany: jest.fn().mockResolvedValue(events),
      },
      user: { findUnique: jest.fn().mockResolvedValue({ status: 'ACTIVE', roles: [] }) },
      userStoreAccess: { findMany: jest.fn().mockResolvedValue([{ storeId: 'origin' }]) },
    };
    const repository = new PrismaTransfersRepository({
      $transaction: jest.fn((callback: (client: typeof tx) => Promise<unknown>) => callback(tx)),
    } as unknown as PrismaService);

    await expect(repository.get('transfer-id', 'actor', { page: 2, limit: 20 })).resolves.toMatchObject({
      id: 'transfer-id',
      events,
      eventPagination: { page: 2, limit: 20, total: 45, pages: 3 },
    });
    expect(tx.stockTransferEvent.count).toHaveBeenCalledWith({ where: { transferId: 'transfer-id' } });
    expect(tx.stockTransferEvent.findMany).toHaveBeenCalledWith({
      where: { transferId: 'transfer-id' },
      skip: 20,
      take: 20,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: { id: true, action: true, createdAt: true },
    });
  });
});

describe('PrismaTransfersRepository transfer stock validation', () => {
  const input = {
    originId: 'origin',
    destinationId: 'destination',
    actorId: 'actor',
    number: 'TR-001',
    lines: [{ productId: 'product-id', quantity: '2.001' }],
  };

  function fixture(available: string) {
    const tx = {
      user: { findUnique: jest.fn().mockResolvedValue({ status: 'ACTIVE', roles: [] }) },
      store: { findUnique: jest.fn().mockResolvedValue({ status: 'ACTIVE' }) },
      userStoreAccess: { findUnique: jest.fn().mockResolvedValue({ userId: 'actor' }) },
      product: {
        findMany: jest
          .fn()
          .mockResolvedValue([{ id: 'product-id', sku: 'PV-01', name: 'Panneau', unit: 'PIECE' }]),
      },
      storeStock: {
        findMany: jest.fn().mockResolvedValue([
          {
            productId: 'product-id',
            quantity: new Prisma.Decimal(available),
            reserved: new Prisma.Decimal('0.500'),
          },
        ]),
      },
      $queryRaw: jest.fn(),
      stockTransfer: {
        create: jest.fn().mockResolvedValue({ id: 'transfer-id', lines: [{ id: 'line-id' }] }),
      },
      stockTransferEvent: { create: jest.fn().mockResolvedValue({}) },
      auditLog: { create: jest.fn().mockResolvedValue({}) },
    };
    const repository = new PrismaTransfersRepository({
      $transaction: jest.fn((work: (client: typeof tx) => Promise<unknown>) => work(tx)),
    } as unknown as PrismaService);
    return { tx, repository };
  }

  it('refuse la création si le stock libre est inférieur à la quantité demandée', async () => {
    const { tx, repository } = fixture('2.500');
    await expect(repository.create(input)).rejects.toThrow(
      'Stock insuffisant pour PV-01 (Panneau) : 2 pièces disponibles.',
    );
    expect(tx.stockTransfer.create).not.toHaveBeenCalled();
  });

  it('crée le transfert si la quantité ne dépasse pas le stock libre', async () => {
    const { tx, repository } = fixture('2.501');
    await expect(repository.create(input)).resolves.toMatchObject({ id: 'transfer-id' });
    expect(tx.storeStock.findMany).toHaveBeenCalledWith({
      where: { storeId: input.originId, productId: { in: ['product-id'] } },
      select: { productId: true, quantity: true, reserved: true },
    });
    expect(tx.stockTransfer.create).toHaveBeenCalledTimes(1);
  });
});
