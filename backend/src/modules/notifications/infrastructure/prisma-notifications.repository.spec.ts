import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { PrismaNotificationsRepository } from './prisma-notifications.repository';

describe('PrismaNotificationsRepository.feed', () => {
  const tx = {
    $queryRaw: jest.fn(),
    companySettings: { findFirst: jest.fn() },
    auditLog: { findMany: jest.fn(), count: jest.fn() },
  };
  const prisma = {
    $transaction: jest.fn(async (work: (client: typeof tx) => Promise<unknown>) => work(tx)),
  } as unknown as PrismaService;
  const repository = new PrismaNotificationsRepository(prisma);

  beforeEach(() => {
    jest.clearAllMocks();
    tx.$queryRaw.mockResolvedValue([{ roleCodes: ['ADMIN'], permissions: [], stores: [] }]);
    tx.companySettings.findFirst.mockResolvedValue({ notificationsEnabled: true });
    tx.auditLog.findMany.mockResolvedValue([]);
    tx.auditLog.count.mockResolvedValue(0);
  });

  it('résout le périmètre et les droits en une lecture, puis retourne le flux', async () => {
    await expect(repository.feed('00000000-0000-4000-8000-000000000001')).resolves.toEqual({
      enabled: true,
      unread: 0,
      items: [],
    });

    expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
    const query = tx.$queryRaw.mock.calls[0][0] as Prisma.Sql;
    expect(query.sql).toContain('"UserStoreAccess"');
    expect(query.values).toContain('00000000-0000-4000-8000-000000000001');
    expect(tx.auditLog.findMany).toHaveBeenCalledTimes(1);
    expect(tx.auditLog.count).toHaveBeenCalledTimes(2);
  });

  it('refuse un compte absent ou inactif avant de lire les notifications', async () => {
    tx.$queryRaw.mockResolvedValue([]);

    await expect(repository.feed('00000000-0000-4000-8000-000000000001')).rejects.toThrow('Compte inactif.');

    expect(tx.companySettings.findFirst).not.toHaveBeenCalled();
    expect(tx.auditLog.findMany).not.toHaveBeenCalled();
    expect(tx.auditLog.count).not.toHaveBeenCalled();
  });
});
