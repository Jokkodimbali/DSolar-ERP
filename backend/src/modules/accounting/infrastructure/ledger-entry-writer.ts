import { ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PostingInput } from '../application/accounting.port';
import { assertBalanced, calendarDate } from '../domain/ledger-policy';
import { SourceType } from '../domain/source-types';
import { auditAccounting, PostedLedgerEntry } from './ledger-context';

type SignedLine = { accountId: string; debit: string | Prisma.Decimal; credit: string | Prisma.Decimal };

function linesSignature(lines: SignedLine[]): string {
  return lines
    .map((line) =>
      [
        line.accountId,
        new Prisma.Decimal(line.debit).toFixed(2),
        new Prisma.Decimal(line.credit).toFixed(2),
      ].join(':'),
    )
    .sort()
    .join('|');
}

/**
 * Enregistre et valide une écriture équilibrée. Idempotent sur `operationKey` :
 * une même clé rejouée avec un contenu identique renvoie l'écriture existante.
 */
export async function writeLedgerEntry(
  tx: Prisma.TransactionClient,
  input: PostingInput,
  actor: string,
  reversalOfId?: string,
  source?: { sourceType: SourceType; sourceId: string },
): Promise<PostedLedgerEntry> {
  try {
    assertBalanced(input.lines);
  } catch {
    throw new ConflictException('Écriture invalide ou déséquilibrée.');
  }
  const date = calendarDate(input.date);
  const previous = await tx.ledgerEntry.findUnique({
    where: { operationKey: input.operationKey },
    include: { lines: true },
  });
  if (previous) {
    if (
      previous.actorId !== actor ||
      previous.periodId !== input.periodId ||
      previous.journalId !== input.journalId ||
      previous.date.getTime() !== date.getTime() ||
      previous.description !== input.description ||
      previous.reversalOfId !== (reversalOfId ?? null) ||
      previous.sourceType !== (source?.sourceType ?? null) ||
      previous.sourceId !== (source?.sourceId ?? null) ||
      !previous.postedAt ||
      linesSignature(previous.lines) !== linesSignature(input.lines)
    )
      throw new ConflictException('Clé opération déjà utilisée.');
    return previous;
  }
  const period = await tx.ledgerPeriod.findUnique({ where: { id: input.periodId } });
  if (!period || period.closedAt || date < period.startsAt || date > period.endsAt)
    throw new ConflictException('Période clôturée ou date hors période.');
  if (!(await tx.ledgerJournal.findUnique({ where: { id: input.journalId } })))
    throw new NotFoundException('Journal introuvable.');
  const ids = [...new Set(input.lines.map((line) => line.accountId))];
  if ((await tx.ledgerAccount.count({ where: { id: { in: ids } } })) !== ids.length)
    throw new NotFoundException('Compte introuvable.');
  const entry = await tx.ledgerEntry.create({
    data: {
      journalId: input.journalId,
      periodId: input.periodId,
      date,
      description: input.description,
      operationKey: input.operationKey,
      actorId: actor,
      reversalOfId,
      ...source,
    },
  });
  await tx.ledgerLine.createMany({ data: input.lines.map((line) => ({ ...line, entryId: entry.id })) });
  const posted = await tx.ledgerEntry.update({
    where: { id: entry.id },
    data: { postedAt: new Date() },
    include: { lines: true },
  });
  if (source) await tx.ledgerAutomationFailure.deleteMany({ where: { periodId: input.periodId, ...source } });
  await auditAccounting(tx, actor, reversalOfId ? 'LEDGER_ENTRY_REVERSED' : 'LEDGER_ENTRY_POSTED', entry.id);
  return posted;
}
