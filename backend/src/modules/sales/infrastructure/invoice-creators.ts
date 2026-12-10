import { Prisma } from '@prisma/client';

/** Nom du compte qui a créé chaque facture, tel qu'enregistré dans le journal d'audit. */
export async function invoiceCreatorNames(
  db: Pick<Prisma.TransactionClient, 'auditLog'>,
  invoiceIds: string[],
): Promise<Map<string, string>> {
  if (!invoiceIds.length) return new Map();
  const entries = await db.auditLog.findMany({
    where: { entityType: 'Invoice', action: 'INVOICE_CREATED', entityId: { in: invoiceIds } },
    select: { entityId: true, actor: { select: { fullName: true } } },
  });
  return new Map(entries.flatMap((entry) => (entry.actor ? [[entry.entityId, entry.actor.fullName]] : [])));
}
