import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';

/**
 * Réserve la session ouverte du magasin pour un règlement en espèces, avant que celui-ci ne touche
 * la comptabilité : même ordre qu’une clôture de caisse, donc aucun interblocage. Écrire sur la
 * session fait recommencer une clôture en cours, qui ignorerait sinon cette entrée.
 * Sans session, ou si plusieurs caisses sont possibles, le règlement reste à rapprocher.
 */
export async function lockCashSession(
  tx: Prisma.TransactionClient,
  method: string,
  storeIds: string[],
): Promise<string | null> {
  const [storeId, ...otherStores] = storeIds;
  if (method !== 'CASH' || !storeId || otherStores.length) return null;
  const [session, ...otherSessions] = await tx.cashSession.findMany({
    where: { closedAt: null, register: { storeId } },
    select: { id: true },
    take: 2,
  });
  if (!session || otherSessions.length) return null;
  const open = await tx.$executeRaw`
    UPDATE "CashSession" SET "openedBy" = "openedBy" WHERE id = ${session.id}::uuid AND "closedAt" IS NULL`;
  return open ? session.id : null;
}

/** Fait entrer le règlement dans la session réservée par `lockCashSession`, dans la même transaction. */
export async function enterCashPayment(
  tx: Prisma.TransactionClient,
  sessionId: string,
  payment: { id: string; amount: Prisma.Decimal },
  storeId: string,
  actorId: string,
): Promise<void> {
  const movement = await tx.cashMovement.create({
    data: {
      sessionId,
      amount: payment.amount,
      reason: 'Encaissement commercial',
      operationKey: randomUUID(),
      paymentId: payment.id,
      actorId,
    },
  });
  await tx.auditLog.create({
    data: {
      actorId,
      storeId,
      action: 'CASH_PAYMENT_RECONCILED',
      entityType: 'Treasury',
      entityId: movement.id,
      payload: { paymentId: payment.id, automatic: true },
    },
  });
}
