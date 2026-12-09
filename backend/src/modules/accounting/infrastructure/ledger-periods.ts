import { Prisma } from '@prisma/client';
import { calendarDate } from '../domain/ledger-policy';
import { auditAccounting, nextCalendarDay, previousCalendarDay } from './ledger-context';

/** Active l'automatisation d'une période, ou la réattribue à l'acteur donné. */
export async function ensureAutomation(tx: Prisma.TransactionClient, periodId: string, actorId: string) {
  const existing = await tx.ledgerAutomation.findUnique({ where: { periodId } });
  if (existing) {
    if (existing.actorId === actorId) return;
    await tx.ledgerAutomation.update({
      where: { periodId },
      data: { actorId, revision: { increment: 1 } },
    });
    await auditAccounting(tx, actorId, 'LEDGER_AUTOMATION_ACTOR_REASSIGNED', periodId);
    return;
  }
  await tx.ledgerAutomation.create({ data: { periodId, enabled: true, actorId } });
  await auditAccounting(tx, actorId, 'LEDGER_AUTOMATION_ENABLED', periodId);
}

/** Intervalles de l'année non couverts par une période existante. */
function uncoveredRanges(
  periods: { startsAt: Date; endsAt: Date }[],
  startsAt: Date,
  endsAt: Date,
): { start: Date; end: Date }[] {
  const gaps: { start: Date; end: Date }[] = [];
  let cursor = startsAt;
  for (const period of periods) {
    const periodStart = period.startsAt < startsAt ? startsAt : period.startsAt;
    const periodEnd = period.endsAt > endsAt ? endsAt : period.endsAt;
    if (periodStart > cursor) gaps.push({ start: cursor, end: previousCalendarDay(periodStart) });
    if (periodEnd >= cursor) cursor = nextCalendarDay(periodEnd);
    if (cursor > endsAt) break;
  }
  if (cursor <= endsAt) gaps.push({ start: cursor, end: endsAt });
  return gaps;
}

/** Garantit que chaque jour de l'année appartient à une période comptable automatisée. */
export async function ensurePeriodForYear(tx: Prisma.TransactionClient, actorId: string, year: number) {
  const startsAt = calendarDate(`${year}-01-01`);
  const endsAt = calendarDate(`${year}-12-31`);
  // The database lock and transaction retry keep multiple Render instances idempotent.
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(${621882000n + BigInt(year)}::bigint)::text AS lock_result`;
  const periods = await tx.ledgerPeriod.findMany({
    where: { startsAt: { lte: endsAt }, endsAt: { gte: startsAt } },
    orderBy: [{ startsAt: 'asc' }, { endsAt: 'asc' }],
  });
  for (const period of periods) {
    if (!period.closedAt) await ensureAutomation(tx, period.id, actorId);
  }

  for (const [index, gap] of uncoveredRanges(periods, startsAt, endsAt).entries()) {
    const isFullYear = gap.start.getTime() === startsAt.getTime() && gap.end.getTime() === endsAt.getTime();
    const suffix = `${gap.start.toISOString().slice(0, 10)} - ${gap.end.toISOString().slice(0, 10)}`;
    const period = await tx.ledgerPeriod.create({
      data: {
        name: isFullYear
          ? `Exercice comptable ${year}`
          : `Exercice comptable ${year} (${index + 1}: ${suffix})`,
        startsAt: gap.start,
        endsAt: gap.end,
      },
    });
    await ensureAutomation(tx, period.id, actorId);
    await auditAccounting(tx, actorId, 'LEDGER_PERIOD_CREATED', period.id);
  }
}
