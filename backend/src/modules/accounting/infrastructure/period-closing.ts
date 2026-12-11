import { ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { aggregateCents } from '../domain/ledger-policy';
import { statementsForPeriod } from './financial-statements-snapshot';
import { auditAccounting, companyToday, nextCalendarDay } from './ledger-context';
import { pendingSources } from './pending-sources';
import { unsettledVatMonths } from './vat-settlement';

/**
 * Clôture une période après vérification de toutes les conditions comptables.
 * - `manual` : clôture demandée par un administrateur.
 * - `automatic` : clôture du worker, réservée aux périodes échues.
 */
export async function closePeriod(
  tx: Prisma.TransactionClient,
  id: string,
  actor: string,
  mode: 'manual' | 'automatic',
) {
  const automatic = mode === 'automatic';
  const period = await tx.ledgerPeriod.findUnique({ where: { id } });
  if (!period) throw new NotFoundException('Période introuvable.');
  if (period.closedAt) return period;
  if (automatic && period.endsAt >= (await companyToday(tx)))
    throw new ConflictException('Une période ne peut être clôturée avant sa date de fin.');
  if (await tx.ledgerEntry.count({ where: { periodId: id, postedAt: null } }))
    throw new ConflictException('Écritures non validées.');
  if ((await pendingSources(tx, period.startsAt, period.endsAt, 1)).length)
    throw new ConflictException('Des pièces métier restent à comptabiliser.');
  if ((await unsettledVatMonths(tx, nextCalendarDay(period.endsAt))).length)
    throw new ConflictException('La TVA de la période reste à liquider.');

  const statements = await statementsForPeriod(tx, period);
  if (statements.pendingSources !== '0' || statements.unpostedEntries !== 0)
    throw new ConflictException('Des opérations comptables antérieures restent à traiter.');
  if (statements.priorOpenPeriods !== 0)
    throw new ConflictException('Les périodes précédentes doivent être clôturées avant celle-ci.');
  if (automatic && !statements.complete) throw new ConflictException('Les états financiers sont incomplets.');
  if (statements.coverage.unvaluedStockItems !== '0')
    throw new ConflictException(
      'Clôture impossible : la valeur du stock en fin de période n’est pas disponible.',
    );
  if (statements.coverage.cashVarianceSessions !== '0')
    throw new ConflictException('Clôture impossible : des écarts de caisse restent à traiter.');
  if (aggregateCents(statements.coverage.unreconciledSuspenseBalance) !== 0n)
    throw new ConflictException(
      'Clôture impossible : le compte d’attente 471000 contient encore un solde à rapprocher.',
    );
  if (automatic) {
    // `complete` est déjà vérifié plus haut en mode automatique ; le test sert au typage.
    if (!statements.complete || !statements.balanceSheet.balanced)
      throw new ConflictException('Les états financiers ne sont pas équilibrés.');
  } else if (!statements.complete || !statements.balanceSheet.balanced) {
    throw new ConflictException('Les états financiers sont incomplets ou déséquilibrés.');
  }

  const result = await tx.ledgerPeriod.update({
    where: { id },
    data: { closedAt: new Date(), closedBy: actor },
  });
  await auditAccounting(tx, actor, 'LEDGER_PERIOD_CLOSED', id);
  return result;
}
