import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { PrismaCommercialSearchRepository } from './prisma-commercial-search.repository';

// Le portefeuille commercial a ses propres tests : ici, l’acteur voit toutes les ventes.
jest.mock('./commercial-scope', () => ({
  commercialScope: () => Promise.resolve({}),
  assertCommercialOwner: () => Promise.resolve(),
}));

describe('PrismaCommercialSearchRepository.search', () => {
  const prisma = {
    user: { findFirst: jest.fn() },
    store: { findMany: jest.fn() },
    userStoreAccess: { findMany: jest.fn() },
    salesOrder: { findMany: jest.fn(), count: jest.fn() },
  };
  const repository = new PrismaCommercialSearchRepository(prisma as unknown as PrismaService);
  const actorId = '00000000-0000-4000-8000-000000000001';

  beforeEach(() => {
    jest.clearAllMocks();
    prisma.salesOrder.findMany.mockResolvedValue([]);
    prisma.salesOrder.count.mockResolvedValue(0);
  });

  it('filtre les commandes des administrateurs sur les magasins actifs sans charger leurs identifiants', async () => {
    prisma.user.findFirst.mockResolvedValue({ id: actorId });

    await repository.search('orders', actorId, { page: 1, limit: 5 });

    expect(prisma.store.findMany).not.toHaveBeenCalled();
    expect(prisma.userStoreAccess.findMany).not.toHaveBeenCalled();
    expect(prisma.salesOrder.findMany.mock.calls[0]?.[0].where.lines).toEqual({
      some: { store: { status: 'ACTIVE' } },
      every: { store: { status: 'ACTIVE' } },
    });
  });

  it('applique les magasins autorisés directement au filtre des commandes', async () => {
    prisma.user.findFirst.mockResolvedValue(null);

    await repository.search('orders', actorId, { storeId: 'store-1', page: 1, limit: 5 });

    expect(prisma.store.findMany).not.toHaveBeenCalled();
    expect(prisma.userStoreAccess.findMany).not.toHaveBeenCalled();
    expect(prisma.salesOrder.findMany.mock.calls[0]?.[0].where.lines).toEqual({
      some: {
        storeId: 'store-1',
        store: {
          status: 'ACTIVE',
          userAccess: { some: { userId: actorId, user: { status: 'ACTIVE' } } },
        },
      },
      every: {
        store: {
          status: 'ACTIVE',
          userAccess: { some: { userId: actorId, user: { status: 'ACTIVE' } } },
        },
      },
    });
  });
});
