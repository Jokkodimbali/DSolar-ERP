import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';

/**
 * Fait entrer un règlement en espèces dans la session ouverte du magasin, dans la transaction de
 * l’encaissement. Sans session, ou si plusieurs caisses sont possibles, il reste à rapprocher.
 */
export async function enterCashPayment(
  tx: Prisma.TransactionClient,
  payment: { id: string; amount: Prisma.Decimal; method: string },
  storeIds: string[],
  actorId: string,
): Promise<void> {
  const [storeId, ...otherStores] = storeIds;
  if (payment.method !== 'CASH' || !storeId || otherStores.length) return;
  const [session, ...otherSessions] = await tx.cashSession.findMany({
    where: { closedAt: null, register: { storeId } },
    select: { id: true },
    take: 2,
  });
  if (!session || otherSessions.length) return;
  const movement = await tx.cashMovement.create({
    data: {
      sessionId: session.id,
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
