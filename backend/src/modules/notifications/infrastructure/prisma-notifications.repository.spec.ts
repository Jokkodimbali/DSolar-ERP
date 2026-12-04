import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { PrismaNotificationsRepository } from './prisma-notifications.repository';

describe('PrismaNotificationsRepository.feed', () => {
  const prisma = {
    $queryRaw: jest.fn(),
    companySettings: { findFirst: jest.fn() },
    auditLog: { findMany: jest.fn(), count: jest.fn() },
  };
  const repository = new PrismaNotificationsRepository(prisma as unknown as PrismaService);

  beforeEach(() => {
    jest.clearAllMocks();
    prisma.$queryRaw.mockResolvedValue([{ roleCodes: ['ADMIN'], permissions: [], stores: [] }]);
    prisma.companySettings.findFirst.mockResolvedValue({ notificationsEnabled: true });
    prisma.auditLog.findMany.mockResolvedValue([]);
    prisma.auditLog.count.mockResolvedValue(0);
  });

  it('résout le périmètre et les droits en une lecture, puis retourne le flux', async () => {
    await expect(repository.feed('00000000-0000-4000-8000-000000000001')).resolves.toEqual({
      enabled: true,
      unread: 0,
      items: [],
    });

    expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
    const query = prisma.$queryRaw.mock.calls[0][0] as Prisma.Sql;
    expect(query.sql).toContain('"UserStoreAccess"');
    expect(query.values).toContain('00000000-0000-4000-8000-000000000001');
    expect(prisma.auditLog.findMany).toHaveBeenCalledTimes(1);
    expect(prisma.auditLog.count).toHaveBeenCalledTimes(2);
  });

  it('refuse un compte absent ou inactif avant de lire les notifications', async () => {
    prisma.$queryRaw.mockResolvedValue([]);

    await expect(repository.feed('00000000-0000-4000-8000-000000000001')).rejects.toThrow('Compte inactif.');

    expect(prisma.companySettings.findFirst).toHaveBeenCalledTimes(1);
    expect(prisma.auditLog.findMany).not.toHaveBeenCalled();
    expect(prisma.auditLog.count).not.toHaveBeenCalled();
  });
});
