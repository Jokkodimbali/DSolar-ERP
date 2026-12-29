import { ConflictException, ForbiddenException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { PrismaPaymentsRepository } from './prisma-payments.repository';

// Le portefeuille commercial a ses propres tests : ici, l’acteur voit toutes les ventes.
jest.mock('./commercial-scope', () => ({
  commercialScope: () => Promise.resolve({}),
  assertCommercialOwner: () => Promise.resolve(),
}));

describe('Isolation des paiements par magasin', () => {
  const tx = {
    salesOrder: { findUnique: jest.fn() },
    user: { findUnique: jest.fn() },
    store: { findMany: jest.fn() },
    userStoreAccess: { findMany: jest.fn() },
    payment: { findMany: jest.fn(), create: jest.fn() },
    invoice: { findMany: jest.fn() },
    $queryRaw: jest.fn(),
  };
  const transaction = jest.fn((work: (client: typeof tx) => Promise<unknown>) => work(tx));
  const repository = new PrismaPaymentsRepository({
    $transaction: transaction,
  } as unknown as PrismaService);

  beforeEach(() => {
    jest.clearAllMocks();
    tx.salesOrder.findUnique.mockResolvedValue({
      status: 'DRAFT',
      lines: [{ storeId: 'a' }, { storeId: 'b' }, { storeId: 'a' }],
    });
    tx.user.findUnique.mockResolvedValue({ status: 'ACTIVE', roles: [] });
    tx.userStoreAccess.findMany.mockResolvedValue([{ storeId: 'a' }, { storeId: 'b' }]);
    tx.payment.findMany.mockResolvedValue([{ id: 'payment-1' }]);
  });

  it('lit les paiements et les droits dans le même snapshot transactionnel', async () => {
    await expect(repository.list('order', 'actor')).resolves.toEqual([{ id: 'payment-1' }]);
    expect(transaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
    });
    expect(tx.userStoreAccess.findMany).toHaveBeenCalledWith({
      where: { userId: 'actor', user: { status: 'ACTIVE' }, store: { status: 'ACTIVE' } },
      select: { storeId: true },
    });
  });

  it('refuse un magasinier autorisé sur un seul magasin de la commande', async () => {
    tx.userStoreAccess.findMany.mockResolvedValue([{ storeId: 'a' }]);
    await expect(repository.list('order', 'actor')).rejects.toBeInstanceOf(ForbiddenException);
    expect(tx.payment.findMany).not.toHaveBeenCalled();
  });

  it('refuse même à un administrateur la lecture d’une commande avec magasin inactif', async () => {
    tx.user.findUnique.mockResolvedValue({ status: 'ACTIVE', roles: [{ roleId: 'admin' }] });
    tx.store.findMany.mockResolvedValue([{ id: 'a' }]);
    await expect(repository.list('order', 'actor')).rejects.toBeInstanceOf(ForbiddenException);
    expect(tx.payment.findMany).not.toHaveBeenCalled();
  });

  it('permet à un administrateur actif de lire les paiements sans affectations explicites', async () => {
    tx.user.findUnique.mockResolvedValue({ status: 'ACTIVE', roles: [{ roleId: 'admin' }] });
    tx.store.findMany.mockResolvedValue([{ id: 'a' }, { id: 'b' }]);

    await expect(repository.list('order', 'admin')).resolves.toEqual([{ id: 'payment-1' }]);

    expect(tx.userStoreAccess.findMany).not.toHaveBeenCalled();
  });

  it('refuse un compte désactivé avant toute lecture de paiements', async () => {
    tx.user.findUnique.mockResolvedValue({ status: 'DISABLED', roles: [] });
    await expect(repository.list('order', 'actor')).rejects.toBeInstanceOf(ForbiddenException);
    expect(tx.payment.findMany).not.toHaveBeenCalled();
  });

  it('refuse la lecture des affectations en cas d’accès partiel', async () => {
    tx.userStoreAccess.findMany.mockResolvedValue([{ storeId: 'a' }]);
    await expect(repository.allocationSnapshot('order', 'actor')).rejects.toBeInstanceOf(ForbiddenException);
    expect(tx.payment.findMany).not.toHaveBeenCalled();
    expect(tx.invoice.findMany).not.toHaveBeenCalled();
  });

  it('lit les affectations et les avoirs dans un snapshot commun', async () => {
    tx.payment.findMany.mockResolvedValue([]);
    tx.invoice.findMany.mockResolvedValue([]);
    await expect(repository.allocationSnapshot('order', 'actor')).resolves.toEqual({
      orderId: 'order',
      payments: [],
      invoices: [],
    });
    expect(transaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
    });
  });

  it('protège aussi la synthèse contre un accès partiel aux magasins', async () => {
    tx.userStoreAccess.findMany.mockResolvedValue([{ storeId: 'a' }]);
    await expect(repository.summarySnapshot('order', 'actor')).rejects.toBeInstanceOf(ForbiddenException);
    expect(tx.payment.findMany).not.toHaveBeenCalled();
  });

  it('contrôle les magasins avant de révéler le statut de la commande', async () => {
    tx.userStoreAccess.findMany.mockResolvedValue([{ storeId: 'a' }]);
    const input = {
      amount: '10',
      method: 'CASH' as const,
      idempotencyKey: 'key',
    };
    await expect(repository.record('order', 'actor', input)).rejects.toBeInstanceOf(ForbiddenException);
    tx.userStoreAccess.findMany.mockResolvedValue([{ storeId: 'a' }, { storeId: 'b' }]);
    await expect(repository.record('order', 'actor', input)).rejects.toBeInstanceOf(ConflictException);
    expect(tx.payment.create).not.toHaveBeenCalled();
  });
});
