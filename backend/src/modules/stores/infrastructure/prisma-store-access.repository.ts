import { ForbiddenException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { StoreAccessRepository } from '../application/store-access.repository';

@Injectable()
export class PrismaStoreAccessRepository implements StoreAccessRepository {
  constructor(private readonly prisma: PrismaService) {}

  async hasAccess(userId: string, storeId: string): Promise<boolean> {
    return (
      (await this.prisma.user.count({
        where: {
          id: userId,
          status: 'ACTIVE',
          OR: [{ roles: { some: { role: { code: 'ADMIN' } } } }, { stores: { some: { storeId } } }],
        },
      })) > 0
    );
  }

  async listVisible(userId: string) {
    return this.prisma.$transaction(
      async (tx) => {
        const user = await tx.user.findUnique({
          where: { id: userId },
          select: {
            status: true,
            roles: { where: { role: { code: 'ADMIN' } }, select: { roleId: true } },
          },
        });
        if (!user || user.status !== 'ACTIVE') throw new ForbiddenException('Utilisateur inactif.');
        return tx.store.findMany({
          where: user.roles.length ? {} : { status: 'ACTIVE', userAccess: { some: { userId } } },
          orderBy: { name: 'asc' },
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }
}
