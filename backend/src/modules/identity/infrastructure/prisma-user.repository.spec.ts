import { Prisma } from '@prisma/client';
import { PrismaUserRepository } from './prisma-user.repository';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';

describe('PrismaUserRepository.findAccessById', () => {
  it('charge les droits requis en une requête SQL paramétrée', async () => {
    const queryRaw = jest.fn().mockResolvedValue([
      {
        id: 'user-1',
        status: 'ACTIVE',
        tokenVersion: 3,
        isAdmin: true,
        permissions: ['sales.read', 'products.read'],
      },
    ]);
    const prisma = {
      $queryRaw: queryRaw,
    } as unknown as PrismaService;
    const repository = new PrismaUserRepository(prisma);

    await expect(repository.findAccessById('user-1')).resolves.toEqual({
      id: 'user-1',
      status: 'ACTIVE',
      tokenVersion: 3,
      isAdmin: true,
      permissions: [
        'sales.read',
        'products.read',
        'users.manage',
        'stores.read',
        'stores.manage',
        'products.manage',
        'inventory.read',
        'inventory.manage',
        'sales.manage',
      ],
    });
    expect(queryRaw).toHaveBeenCalledTimes(1);
    const query = queryRaw.mock.calls[0][0] as Prisma.Sql;
    expect(query.sql).toContain('"RolePermission"');
    expect(query.values).toContain('user-1');
  });
});

describe('PrismaUserRepository.updateProfile', () => {
  it('enregistre le mot de passe et révoque les autres sessions en conservant la session courante', async () => {
    const tx = {
      user: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      refreshSession: { updateMany: jest.fn().mockResolvedValue({ count: 2 }) },
      auditLog: { create: jest.fn() },
    };
    const user = {
      id: 'user-1',
      email: 'awa@example.sn',
      fullName: 'Awa Ndiaye',
      passwordHash: 'new-hash',
      status: 'ACTIVE',
      tokenVersion: 0,
      roles: [],
      stores: [],
    };
    const prisma = {
      $transaction: jest.fn(async (operation: (client: unknown) => Promise<unknown>) => operation(tx)),
      user: { findFirst: jest.fn().mockResolvedValue(user) },
    } as unknown as PrismaService;
    const repository = new PrismaUserRepository(prisma);

    await repository.updateProfile('user-1', 'session-current', 'awa@example.sn', 'Awa Ndiaye', 'new-hash', [
      'password',
    ]);

    expect(tx.user.updateMany).toHaveBeenCalledWith({
      where: { id: 'user-1', status: 'ACTIVE' },
      data: { email: 'awa@example.sn', fullName: 'Awa Ndiaye', passwordHash: 'new-hash' },
    });
    expect(tx.refreshSession.updateMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', id: { not: 'session-current' }, revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
    expect(tx.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ actorId: 'user-1', payload: { fields: ['password'] } }),
    });
  });
});

describe('PrismaUserRepository.load', () => {
  it('expose tous les droits et magasins actifs à un administrateur même sans affectation explicite', async () => {
    const findFirst = jest.fn().mockResolvedValue({
      id: 'admin-id',
      email: 'admin@example.sn',
      fullName: 'Administrateur',
      passwordHash: 'hash',
      status: 'ACTIVE',
      tokenVersion: 1,
      roles: [
        {
          role: {
            code: 'ADMIN',
            permissions: [{ permission: { code: 'sales.read' } }],
          },
        },
      ],
      stores: [],
    });
    const findMany = jest.fn().mockResolvedValue([{ id: 'store-1' }, { id: 'store-2' }]);
    const repository = new PrismaUserRepository({
      user: { findFirst },
      store: { findMany },
    } as unknown as PrismaService);

    await expect(repository.findById('admin-id')).resolves.toMatchObject({
      permissions: [
        'sales.read',
        'users.manage',
        'stores.read',
        'stores.manage',
        'products.read',
        'products.manage',
        'inventory.read',
        'inventory.manage',
        'sales.manage',
      ],
      storeIds: ['store-1', 'store-2'],
    });
  });
});
