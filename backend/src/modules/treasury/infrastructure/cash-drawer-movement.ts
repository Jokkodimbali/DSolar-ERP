import { randomUUID } from 'node:crypto';
import { ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

export interface CashDrawerMovement {
  sessionId: string;
  /** Restreint la session au magasin concerné par la dépense. */
  storeId?: string;
  amount: Prisma.Decimal;
  actorId: string;
  reason: string;
  reversalOfId?: string;
}

/**
 * À appeler avant de lire le solde d'une session pour y écrire : entrées, sorties et clôture passent
 * l'une après l'autre, donc aucune ne calcule un solde périmé.
 */
export async function lockSession(tx: Prisma.TransactionClient, sessionId: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM "CashSession" WHERE id = ${sessionId}::uuid FOR UPDATE`;
}

/** Entrée ou sortie d'espèces d'une session ouverte, sans jamais passer en négatif. */
export async function recordDrawerMovement(tx: Prisma.TransactionClient, input: CashDrawerMovement) {
  await lockSession(tx, input.sessionId);
  const session = await tx.cashSession.findFirst({
    where: {
      id: input.sessionId,
      closedAt: null,
      ...(input.storeId ? { register: { storeId: input.storeId } } : {}),
    },
    include: { register: { select: { storeId: true } } },
  });
  if (!session) throw new ConflictException('Session ouverte du magasin obligatoire.');
  const total = await tx.cashMovement.aggregate({
    where: { sessionId: input.sessionId },
    _sum: { amount: true },
  });
  const next = session.opening.plus(total._sum.amount ?? 0).plus(input.amount);
  if (next.lt(0) || next.gt('9999999999999999.99'))
    throw new ConflictException('Solde de caisse insuffisant ou hors limite.');
  const movement = await tx.cashMovement.create({
    data: {
      sessionId: input.sessionId,
      amount: input.amount,
      actorId: input.actorId,
      reason: input.reason,
      operationKey: randomUUID(),
      reversalOfId: input.reversalOfId,
    },
  });
  return { movement, storeId: session.register.storeId };
}
