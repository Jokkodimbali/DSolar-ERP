import { ForbiddenException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { StoreAccessRepository } from '../application/store-access.repository';
import { ALL_STORE_ROLES } from '../../identity/domain/internal-permissions';

@Injectable()
export class PrismaStoreAccessRepository implements StoreAccessRepository {
  constructor(private readonly prisma: PrismaService) {}

  async hasAccess(userId: string, storeId: string): Promise<boolean> {
    return (
      (await this.prisma.user.count({
        where: {
          id: userId,
          status: 'ACTIVE',
          OR: [
            { roles: { some: { role: { code: { in: [...ALL_STORE_ROLES] } } } } },
            { stores: { some: { storeId } } },
          ],
        },
      })) > 0
    );
  }

  async listVisible(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        status: true,
        roles: { select: { role: { select: { code: true } } } },
      },
    });
    if (!user || user.status !== 'ACTIVE') throw new ForbiddenException('Utilisateur inactif.');
    const codes = user.roles.map((row) => row.role.code);
    // L’administrateur voit aussi les magasins inactifs, pour pouvoir les réactiver.
    const where = codes.includes('ADMIN')
      ? {}
      : codes.some((code) => (ALL_STORE_ROLES as readonly string[]).includes(code))
        ? { status: 'ACTIVE' as const }
        : { status: 'ACTIVE' as const, userAccess: { some: { userId } } };
    return this.prisma.store.findMany({
      where,
      orderBy: { name: 'asc' },
    });
  }
}
