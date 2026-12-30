import { ForbiddenException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';

type Database = Prisma.TransactionClient | PrismaService;

/**
 * Ventes visibles : toutes pour l’administrateur, les siennes pour un commercial.
 * Les clients sont communs à l’équipe ; une vente appartient au commercial qui la fait.
 */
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

type Owned = { commercialId: string | null; commercial?: { id: string; fullName: string } | null };

/** Un commercial voit les coordonnées de tous les clients, jamais quel collègue les suit. */
export function hideOwner<T extends Owned>(customer: T, scope: { commercialId?: string }): T {
  if (!scope.commercialId || customer.commercialId === scope.commercialId) return customer;
  return { ...customer, commercialId: null, commercial: null };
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
