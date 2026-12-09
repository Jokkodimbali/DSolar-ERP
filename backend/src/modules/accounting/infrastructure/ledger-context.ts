import { ConflictException, ForbiddenException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { calendarDate } from '../domain/ledger-policy';

export const DEFAULT_TIME_ZONE = 'Africa/Dakar';
const DAY_MS = 86400000;

export type PostedLedgerEntry = Prisma.LedgerEntryGetPayload<{ include: { lines: true } }>;

export function currentCalendarDate(timeZone = DEFAULT_TIME_ZONE): Date {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    })
      .formatToParts(new Date())
      .map((part) => [part.type, part.value]),
  );
  return calendarDate(`${parts['year']}-${parts['month']}-${parts['day']}`);
}

export function previousCalendarDay(date: Date): Date {
  return calendarDate(new Date(date.getTime() - DAY_MS).toISOString().slice(0, 10));
}

export function nextCalendarDay(date: Date): Date {
  return calendarDate(new Date(date.getTime() + DAY_MS).toISOString().slice(0, 10));
}

/** Date du jour dans le fuseau horaire configuré pour l'entreprise. */
export async function companyToday(client: Pick<Prisma.TransactionClient, 'companySettings'>): Promise<Date> {
  const settings = await client.companySettings.findFirst({
    orderBy: { revision: 'desc' },
    select: { timeZone: true },
  });
  return currentCalendarDate(settings?.timeZone || DEFAULT_TIME_ZONE);
}

export function auditAccounting(
  tx: Prisma.TransactionClient,
  actorId: string,
  action: string,
  entityId: string,
) {
  return tx.auditLog.create({ data: { actorId, action, entityId, entityType: 'Accounting' } });
}

/** Premier administrateur actif, utilisé comme acteur des traitements automatiques. */
export function findAutomationActor(prisma: PrismaService) {
  return prisma.user.findFirst({
    where: { status: 'ACTIVE', roles: { some: { role: { code: 'ADMIN' } } } },
    orderBy: { id: 'asc' },
    select: { id: true },
  });
}

/**
 * Exécute un travail comptable dans une transaction sérialisable réservée aux administrateurs actifs,
 * avec nouvelle tentative sur conflit de sérialisation.
 */
export async function runAccountingTransaction<T>(
  prisma: PrismaService,
  actor: string,
  work: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await prisma.$transaction(
        async (tx) => {
          const user = await tx.user.findFirst({
            where: { id: actor, status: 'ACTIVE', roles: { some: { role: { code: 'ADMIN' } } } },
          });
          if (!user) throw new ForbiddenException('Accès comptabilité interdit.');
          return work(tx);
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 30000 },
      );
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034' && attempt < 2) {
        await new Promise((resolve) => setTimeout(resolve, 40 * (attempt + 1)));
        continue;
      }
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        ['P2002', 'P2003', 'P2034'].includes(error.code)
      )
        throw new ConflictException('Opération concurrente, référence invalide ou doublon.');
      throw error;
    }
  }
  throw new ConflictException('Opération concurrente, veuillez réessayer.');
}
