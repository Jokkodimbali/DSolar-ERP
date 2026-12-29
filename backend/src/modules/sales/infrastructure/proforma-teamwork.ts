import { ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

async function lastActor(tx: Prisma.TransactionClient, action: string, entityId: string) {
  const entry = await tx.auditLog.findFirst({
    where: { action, entityId },
    orderBy: { createdAt: 'desc' },
    select: { actorId: true, actor: { select: { fullName: true } } },
  });
  return entry ? { id: entry.actorId, name: entry.actor?.fullName ?? 'un collègue' } : null;
}

/**
 * Refuse d’agir sur un devis différent de celui affiché au vendeur. Chaque modification
 * recrée toutes les lignes : leurs identifiants désignent donc une version précise du devis.
 */
export async function assertProformaAsSeen(
  tx: Prisma.TransactionClient,
  proformaId: string,
  seenLineIds?: string[],
): Promise<void> {
  if (!seenLineIds) return;
  const lines = await tx.proformaLine.findMany({ where: { proformaId }, select: { id: true } });
  const seen = new Set(seenLineIds);
  if (lines.length === seen.size && lines.every((line) => seen.has(line.id))) return;
  const author = await lastActor(tx, 'PROFORMA_UPDATED', proformaId);
  throw new ConflictException(
    `Ce devis a été modifié par ${author?.name ?? 'un collègue'} entre-temps. Rien n’a été enregistré : rouvrez-le pour voir sa version.`,
  );
}

/** Un second vendeur ne doit pas croire son encaissement enregistré sur une commande déjà validée. */
export async function assertValidatedBySameSeller(
  tx: Prisma.TransactionClient,
  orderId: string,
  actorId: string,
): Promise<void> {
  const seller = await lastActor(tx, 'SALES_ORDER_CONFIRMED', orderId);
  if (seller && seller.id !== actorId)
    throw new ConflictException(
      `Ce devis a déjà été validé par ${seller.name}. Votre encaissement n’a pas été enregistré.`,
    );
}
