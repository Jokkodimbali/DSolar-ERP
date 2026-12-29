import { ForbiddenException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';

type Database = Prisma.TransactionClient | PrismaService;

/** Le magasin donne accès au stock ; il ne donne jamais accès au portefeuille d'un collègue. */
export async function commercialScope(db: Database, actorId: string): Promise<{ commercialId?: string }> {
  const actor = await db.user.findUnique({
    where: { id: actorId },
    select: { status: true, roles: { select: { role: { select: { code: true } } } } },
  });
  if (!actor || actor.status !== 'ACTIVE') throw new ForbiddenException('Compte inactif.');
  const codes = actor.roles.map(({ role }) => role.code);
  if (codes.includes('ADMIN')) return {};
  if (codes.includes('COMMERCIAL')) return { commercialId: actorId };
  throw new ForbiddenException('Accès commercial non autorisé.');
}

export async function assertCommercialOwner(
  db: Database,
  actorId: string,
  ownerId: string | null,
): Promise<void> {
  if (ownerId === actorId) return;
  const scope = await commercialScope(db, actorId);
  if (scope.commercialId && scope.commercialId !== ownerId)
    throw new ForbiddenException('Cette opération appartient à un autre portefeuille commercial.');
}

/**
 * Lit le client et empêche son attribution à un autre commercial jusqu’à la fin de la transaction.
 * Sans ce verrou, un devis créé pendant l’attribution resterait à l’ancien responsable.
 */
export async function lockCustomer(
  tx: Prisma.TransactionClient,
  id: string,
): Promise<{ name: string; commercialId: string | null } | undefined> {
  const [customer] = await tx.$queryRaw<Array<{ name: string; commercialId: string | null }>>`
    SELECT name, "commercialId" FROM "Customer" WHERE id = ${id}::uuid FOR SHARE`;
  return customer;
}
