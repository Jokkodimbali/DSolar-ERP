import { ForbiddenException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { accessibleActiveStoreIds, assertActiveStoreAccess } from './store-access';

describe('Portée globale des magasins', () => {
  const tx = {
    user: { findUnique: jest.fn() },
    store: { findMany: jest.fn() },
    userStoreAccess: { findMany: jest.fn() },
  } as unknown as Prisma.TransactionClient;
  const user = tx.user as unknown as { findUnique: jest.Mock };
  const stores = tx.store as unknown as { findMany: jest.Mock };
  const accesses = tx.userStoreAccess as unknown as { findMany: jest.Mock };

  beforeEach(() => {
    jest.clearAllMocks();
    user.findUnique.mockResolvedValue({ status: 'ACTIVE', roles: [] });
    stores.findMany.mockResolvedValue([{ id: 'store-a' }, { id: 'store-b' }]);
    accesses.findMany.mockResolvedValue([{ storeId: 'store-a' }]);
  });

  it('retourne tous les magasins actifs à un administrateur sans affectation explicite', async () => {
    user.findUnique.mockResolvedValue({ status: 'ACTIVE', roles: [{ roleId: 'admin' }] });
    await expect(accessibleActiveStoreIds(tx, 'admin')).resolves.toEqual(['store-a', 'store-b']);
    expect(stores.findMany).toHaveBeenCalledWith({ where: { status: 'ACTIVE' }, select: { id: true } });
    expect(accesses.findMany).not.toHaveBeenCalled();
  });

  it('garde les comptes non administrateurs limités à leurs magasins actifs affectés', async () => {
    await expect(accessibleActiveStoreIds(tx, 'user')).resolves.toEqual(['store-a']);
    expect(accesses.findMany).toHaveBeenCalledWith({
      where: { userId: 'user', user: { status: 'ACTIVE' }, store: { status: 'ACTIVE' } },
      select: { storeId: true },
    });
    expect(stores.findMany).not.toHaveBeenCalled();
  });

  it('permet à l’administrateur de traiter une commande multi-magasins', async () => {
    user.findUnique.mockResolvedValue({ status: 'ACTIVE', roles: [{ roleId: 'admin' }] });
    await expect(assertActiveStoreAccess(tx, 'admin', ['store-a', 'store-b'])).resolves.toBeUndefined();
  });

  it('refuse toujours les accès non affectés aux comptes non administrateurs', async () => {
    await expect(assertActiveStoreAccess(tx, 'user', ['store-a', 'store-b'])).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });
});
