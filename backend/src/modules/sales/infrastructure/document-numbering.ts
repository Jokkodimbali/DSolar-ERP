import { Prisma } from '@prisma/client';
import { companyToday } from '../../accounting/infrastructure/ledger-context';

/**
 * Numéro suivant d'une pièce, sans trou : le compteur de l'année est avancé dans
 * la même transaction que la pièce et revient en arrière si elle échoue.
 */
export async function nextDocumentNumber(tx: Prisma.TransactionClient, prefix: 'FAC' | 'AV') {
  const period = String((await companyToday(tx)).getUTCFullYear());
  const counter = await tx.documentSequence.upsert({
    where: { type_period: { type: prefix, period } },
    create: { type: prefix, period, nextNumber: 2 },
    update: { nextNumber: { increment: 1 } },
  });
  return `${prefix}-${period}-${String(counter.nextNumber - 1).padStart(5, '0')}`;
}
