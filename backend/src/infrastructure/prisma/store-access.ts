import { ForbiddenException } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { ALL_STORE_ROLES } from '../../modules/identity/domain/internal-permissions';

type PrismaReadClient = Prisma.TransactionClient | PrismaClient;

export async function accessibleActiveStoreIds(tx: PrismaReadClient, actorId: string): Promise<string[]> {
  const user = await tx.user.findUnique({
    where: { id: actorId },
    select: {
      status: true,
      roles: { where: { role: { code: { in: [...ALL_STORE_ROLES] } } }, select: { roleId: true } },
    },
  });
  if (!user || user.status !== 'ACTIVE') return [];
  if (user.roles.length) {
    const stores = await tx.store.findMany({ where: { status: 'ACTIVE' }, select: { id: true } });
    return stores.map((store) => store.id);
  }
  const accesses = await tx.userStoreAccess.findMany({
    where: { userId: actorId, user: { status: 'ACTIVE' }, store: { status: 'ACTIVE' } },
    select: { storeId: true },
  });
  return accesses.map((access) => access.storeId);
}

export async function assertActiveStoreAccess(
  tx: Prisma.TransactionClient,
  actorId: string,
  storeIds: string[],
  message = 'Accès au magasin refusé.',
): Promise<void> {
  const requested = [...new Set(storeIds)];
  if (!requested.length) throw new ForbiddenException(message);
  const accessible = new Set(await accessibleActiveStoreIds(tx, actorId));
  if (requested.some((storeId) => !accessible.has(storeId))) throw new ForbiddenException(message);
}

export async function assertAnyActiveStoreAccess(
  tx: Prisma.TransactionClient,
  actorId: string,
  storeIds: string[],
  message = 'Accès au magasin refusé.',
): Promise<void> {
  const requested = [...new Set(storeIds)];
  if (!requested.length) throw new ForbiddenException(message);
  const accessible = new Set(await accessibleActiveStoreIds(tx, actorId));
  if (!requested.some((storeId) => accessible.has(storeId))) throw new ForbiddenException(message);
}
