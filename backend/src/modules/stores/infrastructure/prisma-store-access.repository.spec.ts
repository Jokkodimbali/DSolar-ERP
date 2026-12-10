import { ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { PrismaStoreAccessRepository } from './prisma-store-access.repository';

describe('PrismaStoreAccessRepository.listVisible', () => {
  const prisma = {
    user: { findUnique: jest.fn() },
    store: { findMany: jest.fn() },
  };
  const repository = new PrismaStoreAccessRepository(prisma as unknown as PrismaService);
  const userId = '00000000-0000-4000-8000-000000000001';

  beforeEach(() => {
    jest.clearAllMocks();
    prisma.store.findMany.mockResolvedValue([]);
  });

  it('liste tous les magasins pour un administrateur actif', async () => {
    prisma.user.findUnique.mockResolvedValue({ status: 'ACTIVE', roles: [{ role: { code: 'ADMIN' } }] });

    await repository.listVisible(userId);

    expect(prisma.store.findMany).toHaveBeenCalledWith({ where: {}, orderBy: { name: 'asc' } });
  });

  it('limite un utilisateur aux magasins actifs qui lui sont attribués', async () => {
    prisma.user.findUnique.mockResolvedValue({ status: 'ACTIVE', roles: [] });

    await repository.listVisible(userId);

    expect(prisma.store.findMany).toHaveBeenCalledWith({
      where: { status: 'ACTIVE', userAccess: { some: { userId } } },
      orderBy: { name: 'asc' },
    });
  });

  it('montre tous les magasins actifs au commercial, sans affectation', async () => {
    prisma.user.findUnique.mockResolvedValue({ status: 'ACTIVE', roles: [{ role: { code: 'COMMERCIAL' } }] });

    await repository.listVisible(userId);

    expect(prisma.store.findMany).toHaveBeenCalledWith({
      where: { status: 'ACTIVE' },
      orderBy: { name: 'asc' },
    });
  });

  it('refuse un utilisateur absent ou inactif avant de lire les magasins', async () => {
    prisma.user.findUnique.mockResolvedValue({ status: 'DISABLED', roles: [] });

    await expect(repository.listVisible(userId)).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.store.findMany).not.toHaveBeenCalled();
  });
});
