import { randomUUID } from 'node:crypto';
import {
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import {
  AccountingExportData,
  AccountingPort,
  PostingInput,
  StockOpeningLineInput,
} from '../application/accounting.port';
import { AccountClass } from '../domain/financial-statements';
import { calendarDate } from '../domain/ledger-policy';
import { PostingRuleInput, SourceType, validRuleKey } from '../domain/source-types';
import { loadAccountingExportData, loadAccountingWorkspace } from './accounting-workspace';
import { statementsForPeriod, trialBalanceForPeriod } from './financial-statements-snapshot';
import { LEDGER_AUTOMATION_BATCH_SIZE } from './ledger-automation.policy';
import {
  AccountingWriteConflict,
  auditAccounting,
  companyToday,
  DEFAULT_TIME_ZONE,
  findAutomationActor,
  PostedLedgerEntry,
  runAccountingTransaction,
} from './ledger-context';
import { writeLedgerEntry } from './ledger-entry-writer';
import { ensurePeriodForYear } from './ledger-periods';
import { importOpeningStock } from './opening-stock-import';
import { pendingSources } from './pending-sources';
import { closePeriod } from './period-closing';
import { lockSource } from './source-lock';
import { buildSourcePosting } from './source-posting';
import { postStockPeriodValuation } from './stock-period-valuation';
import { ensureSystemAccounting } from './system-accounting';
import { ensureVatSettlements } from './vat-settlement';

type AutomationCandidate = {
  periodId: string;
  actorId: string;
  revision: number;
  type: SourceType;
  id: string;
};

/**
 * Point d'entrée Prisma du module comptable. Chaque méthode ouvre une transaction
 * sérialisable réservée aux administrateurs et délègue le travail aux fichiers spécialisés :
 * - ledger-entry-writer : enregistrement idempotent des écritures ;
 * - stock-period-valuation / opening-stock-import : valorisation du stock ;
 * - financial-statements-snapshot : états financiers et balances ;
 * - period-closing / ledger-periods : cycle de vie des périodes ;
 * - accounting-workspace : données d'écran et d'export.
 */ import { readableLabel } from '../domain/readable-label';

@Injectable()
export class AccountingRepository implements AccountingPort {
  constructor(private readonly prisma: PrismaService) {}

  private transaction<T>(actor: string, work: (tx: Prisma.TransactionClient) => Promise<T>) {
    return runAccountingTransaction(this.prisma, actor, work);
  }

  // ---------------------------------------------------------------------------
  // Consultation
  // ---------------------------------------------------------------------------

  workspace(actor: string, periodId?: string) {
    return this.transaction(actor, (tx) => loadAccountingWorkspace(tx, periodId));
  }

  pending(periodId: string, actor: string) {
    return this.transaction(actor, async (tx) => {
      const period = await tx.ledgerPeriod.findUnique({ where: { id: periodId } });
      if (!period) throw new NotFoundException('Période introuvable.');
      const rows = await pendingSources(tx, period.startsAt, period.endsAt, 101);
      return { periodId, closed: !!period.closedAt, items: rows.slice(0, 100), hasMore: rows.length > 100 };
    });
  }

  statements(periodId: string, actor: string) {
    return this.transaction(actor, async (tx) => {
      const period = await tx.ledgerPeriod.findUnique({ where: { id: periodId } });
      if (!period) throw new NotFoundException('Période introuvable.');
      return statementsForPeriod(tx, period);
    });
  }

  entries(periodId: string, actor: string, accountId?: string, cursor?: string) {
    return this.transaction(actor, async (tx) => {
      if (!(await tx.ledgerPeriod.findUnique({ where: { id: periodId } })))
        throw new NotFoundException('Période introuvable.');
      const where: Prisma.LedgerEntryWhereInput = {
        periodId,
        postedAt: { not: null },
        ...(accountId ? { lines: { some: { accountId } } } : {}),
      };
      if (cursor && !(await tx.ledgerEntry.findFirst({ where: { ...where, id: cursor } })))
        throw new NotFoundException('Curseur invalide.');
      const entries = await tx.ledgerEntry.findMany({
        where,
        include: { lines: { include: { account: true } }, journal: true },
        orderBy: [{ date: 'asc' }, { id: 'asc' }],
        take: 101,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      });
      const page = entries.slice(0, 100);
      return {
        entries: page.map((entry) => ({ ...entry, description: readableLabel(entry.description) })),
        nextCursor: entries.length > 100 ? page[99].id : null,
      };
    });
  }

  trialBalance(periodId: string, actor: string) {
    return this.transaction(actor, async (tx) => {
      if (!(await tx.ledgerPeriod.findUnique({ where: { id: periodId } })))
        throw new NotFoundException('Période introuvable.');
      return trialBalanceForPeriod(tx, periodId);
    });
  }

  exportData(periodId: string, actor: string): Promise<AccountingExportData> {
    return this.transaction(actor, (tx) => loadAccountingExportData(tx, periodId));
  }

  // ---------------------------------------------------------------------------
  // Plan comptable et paramétrage
  // ---------------------------------------------------------------------------

  account(code: string, name: string, actor: string) {
    return this.transaction(actor, async (tx) => {
      const result = await tx.ledgerAccount.create({ data: { code, name } });
      await auditAccounting(tx, actor, 'LEDGER_ACCOUNT_CREATED', result.id);
      return result;
    });
  }

  classify(accountId: string, category: AccountClass, actor: string) {
    return this.transaction(actor, async (tx) => {
      await tx.$queryRaw`SELECT id FROM "LedgerAccount" WHERE id = ${accountId}::uuid FOR UPDATE`;
      if (!(await tx.ledgerAccount.findUnique({ where: { id: accountId } })))
        throw new NotFoundException('Compte introuvable.');
      const existing = await tx.ledgerAccountClassification.findUnique({ where: { accountId } });
      if (existing?.category === category) return existing;
      if (
        existing &&
        (await tx.ledgerLine.count({ where: { accountId, entry: { postedAt: { not: null } } } }))
      )
        throw new ConflictException('Classification déjà utilisée dans une écriture validée.');
      const result = await tx.ledgerAccountClassification.upsert({
        where: { accountId },
        create: { accountId, category, classifiedBy: actor },
        update: { category, classifiedBy: actor, classifiedAt: new Date() },
      });
      await tx.auditLog.create({
        data: {
          actorId: actor,
          entityType: 'Accounting',
          entityId: accountId,
          action: 'LEDGER_ACCOUNT_CLASSIFIED',
          payload: { previous: existing?.category ?? null, category },
        },
      });
      return result;
    });
  }

  journal(code: string, name: string, actor: string) {
    return this.transaction(actor, async (tx) => {
      const result = await tx.ledgerJournal.create({ data: { code, name } });
      await auditAccounting(tx, actor, 'LEDGER_JOURNAL_CREATED', result.id);
      return result;
    });
  }

  rule(input: PostingRuleInput, actor: string) {
    return this.transaction(actor, async (tx) => {
      if (!validRuleKey(input.key)) throw new ConflictException('Clé de règle invalide.');
      const ids = [
        input.debitAccountId,
        input.creditAccountId,
        ...(input.taxAccountId ? [input.taxAccountId] : []),
      ];
      if (new Set(ids).size !== ids.length || (input.taxAccountId && input.key !== 'INVOICE'))
        throw new ConflictException('Imputation invalide.');
      if ((await tx.ledgerAccount.count({ where: { id: { in: ids } } })) !== ids.length)
        throw new NotFoundException('Compte introuvable.');
      if (!(await tx.ledgerJournal.findUnique({ where: { id: input.journalId } })))
        throw new NotFoundException('Journal introuvable.');
      const data = {
        journalId: input.journalId,
        debitAccountId: input.debitAccountId,
        creditAccountId: input.creditAccountId,
        taxAccountId: input.taxAccountId ?? null,
      };
      const rule = await tx.ledgerPostingRule.upsert({
        where: { key: input.key },
        update: data,
        create: { key: input.key, ...data },
      });
      await tx.auditLog.create({
        data: {
          actorId: actor,
          action: 'LEDGER_RULE_UPDATED',
          entityType: 'Accounting',
          entityId: input.key,
          payload: data,
        },
      });
      return rule;
    });
  }

  // ---------------------------------------------------------------------------
  // Écritures
  // ---------------------------------------------------------------------------

  post(input: PostingInput, actor: string) {
    return this.transaction(actor, (tx) => writeLedgerEntry(tx, input, actor));
  }

  reverse(id: string, periodId: string, date: string, reason: string, key: string, actor: string) {
    return this.transaction(actor, async (tx) => {
      const original = await tx.ledgerEntry.findUnique({ where: { id }, include: { lines: true } });
      if (
        !original?.postedAt ||
        original.reversalOfId ||
        original.sourceType ||
        calendarDate(date) < original.date
      )
        throw new ConflictException('Écriture non contrepassable.');
      return writeLedgerEntry(
        tx,
        {
          journalId: original.journalId,
          periodId,
          date,
          description: reason,
          operationKey: key,
          lines: original.lines.map((line) => ({
            accountId: line.accountId,
            debit: line.credit.toFixed(2),
            credit: line.debit.toFixed(2),
          })),
        },
        actor,
        id,
      );
    });
  }

  postSource(
    type: Exclude<SourceType, 'STOCK_PERIODIC_VALUATION'>,
    id: string,
    actor: string,
    scope?: { periodId: string; revision?: number },
  ): Promise<PostedLedgerEntry>;
  postSource(
    type: SourceType,
    id: string,
    actor: string,
    scope?: { periodId: string; revision?: number },
  ): Promise<PostedLedgerEntry | null>;
  postSource(type: SourceType, id: string, actor: string, scope?: { periodId: string; revision?: number }) {
    return this.transaction(actor, async (tx) => {
      if (scope?.revision !== undefined) await this.assertAutomationUnchanged(tx, actor, scope);
      if (type === 'STOCK_PERIODIC_VALUATION')
        return postStockPeriodValuation(tx, id, actor, scope?.periodId);

      const previous = await tx.ledgerEntry.findUnique({
        where: { sourceType_sourceId: { sourceType: type, sourceId: id } },
        include: { lines: true },
      });
      if (previous?.postedAt) {
        if (scope && previous.periodId !== scope.periodId)
          throw new ConflictException('Écriture rattachée à une autre période.');
        await tx.ledgerAutomationFailure.deleteMany({
          where: { periodId: previous.periodId, sourceType: type, sourceId: id },
        });
        return previous;
      }
      if (previous) throw new ConflictException('Écriture source non validée.');

      await lockSource(tx, type, id);
      const posting = await buildSourcePosting(tx, type, id);
      const date = posting.date.toISOString().slice(0, 10);
      const day = calendarDate(date);
      const period = await tx.ledgerPeriod.findFirst({
        where: { startsAt: { lte: day }, endsAt: { gte: day }, closedAt: null },
      });
      if (!period || (scope && period.id !== scope.periodId))
        throw new ConflictException('Aucune période ouverte autorisée à la date de la pièce.');
      return writeLedgerEntry(
        tx,
        {
          journalId: posting.journalId,
          periodId: period.id,
          date,
          description: posting.description,
          operationKey: randomUUID(),
          lines: posting.lines,
        },
        actor,
        posting.reversalOfId,
        { sourceType: type, sourceId: id },
      );
    });
  }

  /** Un traitement automatique échoue si la configuration a changé depuis sa planification. */
  private async assertAutomationUnchanged(
    tx: Prisma.TransactionClient,
    actor: string,
    scope: { periodId: string; revision?: number },
  ) {
    await tx.$queryRaw`SELECT "periodId" FROM "LedgerAutomation" WHERE "periodId" = ${scope.periodId}::uuid FOR UPDATE`;
    const configuration = await tx.ledgerAutomation.findUnique({ where: { periodId: scope.periodId } });
    if (
      !configuration?.enabled ||
      configuration.actorId !== actor ||
      configuration.revision !== scope.revision
    )
      throw new ConflictException('Automatisation désactivée ou configuration modifiée.');
  }

  async postPending(periodId: string, actor: string) {
    const pending = await this.pending(periodId, actor);
    if (pending.closed) throw new ConflictException('Période clôturée.');
    const results: { type: SourceType; id: string; entryId?: string; error?: string }[] = [];
    // Each source gets an independent serializable transaction, allowing progress despite a missing rule.
    for (const item of pending.items.slice(0, 25)) {
      try {
        if (!item.date) throw new ConflictException('Date comptable manquante sur la pièce.');
        const entry = await this.postSource(item.type, item.id, actor, { periodId });
        results.push({ type: item.type, id: item.id, ...(entry ? { entryId: entry.id } : {}) });
      } catch (error) {
        if (!(error instanceof HttpException) || ![404, 409].includes(error.getStatus())) throw error;
        results.push({ type: item.type, id: item.id, error: error.message });
      }
    }
    return { results, remaining: await this.pending(periodId, actor) };
  }

  importOpeningStock(effectiveAt: string, reference: string, lines: StockOpeningLineInput[], actor: string) {
    return this.transaction(actor, (tx) => importOpeningStock(tx, effectiveAt, reference, lines, actor));
  }

  // ---------------------------------------------------------------------------
  // Périodes
  // ---------------------------------------------------------------------------

  period(name: string, start: string, end: string, actor: string) {
    return this.transaction(actor, async (tx) => {
      const startsAt = calendarDate(start);
      const endsAt = calendarDate(end);
      if (startsAt > endsAt) throw new ConflictException('Période invalide.');
      if (
        await tx.ledgerPeriod.findFirst({ where: { startsAt: { lte: endsAt }, endsAt: { gte: startsAt } } })
      )
        throw new ConflictException('Périodes comptables chevauchantes.');
      const result = await tx.ledgerPeriod.create({ data: { name, startsAt, endsAt } });
      await tx.ledgerAutomation.create({
        data: { periodId: result.id, enabled: true, actorId: actor },
      });
      await auditAccounting(tx, actor, 'LEDGER_PERIOD_CREATED', result.id);
      await auditAccounting(tx, actor, 'LEDGER_AUTOMATION_ENABLED', result.id);
      return result;
    });
  }

  close(id: string, actor: string) {
    return this.transaction(actor, (tx) => closePeriod(tx, id, actor, 'manual'));
  }

  // ---------------------------------------------------------------------------
  // Automatisation
  // ---------------------------------------------------------------------------

  automation(periodId: string, actor: string) {
    return this.transaction(actor, async (tx) => {
      const period = await tx.ledgerPeriod.findUnique({ where: { id: periodId } });
      if (!period) throw new NotFoundException('Période introuvable.');
      const config = await tx.ledgerAutomation.findUnique({ where: { periodId } });
      const failures = await tx.ledgerAutomationFailure.findMany({
        where: { periodId },
        orderBy: [{ updatedAt: 'desc' }, { sourceId: 'asc' }],
        take: 100,
      });
      return {
        enabled: config?.enabled ?? false,
        closed: !!period.closedAt,
        configuration: config,
        failures,
      };
    });
  }

  configureAutomation(periodId: string, enabled: boolean, actor: string) {
    return this.transaction(actor, async (tx) => {
      const period = await tx.ledgerPeriod.findUnique({ where: { id: periodId } });
      if (!period) throw new NotFoundException('Période introuvable.');
      if (period.closedAt && enabled) throw new ConflictException('Période clôturée.');
      const config = await tx.ledgerAutomation.upsert({
        where: { periodId },
        create: { periodId, enabled, actorId: actor },
        update: { enabled, actorId: actor, revision: { increment: 1 } },
      });
      await auditAccounting(
        tx,
        actor,
        enabled ? 'LEDGER_AUTOMATION_ENABLED' : 'LEDGER_AUTOMATION_DISABLED',
        periodId,
      );
      return config;
    });
  }

  /** Cycle du worker : crée les périodes manquantes, comptabilise un lot de pièces, clôture les périodes échues. */
  async runAutomaticCycle() {
    await this.ensureCurrentPeriod();
    const candidates = await this.prisma.$queryRaw<AutomationCandidate[]>`
      SELECT a."periodId", a."actorId", a.revision, s.type, s.id
      FROM "LedgerAutomation" a JOIN "LedgerPeriod" p ON p.id = a."periodId"
      JOIN "User" u ON u.id = a."actorId"
      JOIN "LedgerPendingSource" s ON s.date >= p."startsAt" AND s.date < p."endsAt" + 1
      LEFT JOIN "LedgerAutomationFailure" f ON f."periodId" = p.id AND f."sourceType" = s.type AND f."sourceId" = s.id
      WHERE a.enabled AND p."closedAt" IS NULL AND u.status = 'ACTIVE'
        AND EXISTS (SELECT 1 FROM "UserRole" ur JOIN "Role" r ON r.id = ur."roleId" WHERE ur."userId" = u.id AND r.code = 'ADMIN')
        AND (f."nextAttemptAt" IS NULL OR f."nextAttemptAt" <= CURRENT_TIMESTAMP)
      ORDER BY s.priority, s.date, s.type, s.id LIMIT ${LEDGER_AUTOMATION_BATCH_SIZE}
    `;
    let processed = 0;
    let failed = 0;
    for (const item of candidates) {
      try {
        await this.postSource(item.type, item.id, item.actorId, {
          periodId: item.periodId,
          revision: item.revision,
        });
        processed++;
      } catch (error) {
        // Reprise au prochain cycle : ce n’est pas une pièce à régulariser.
        if (error instanceof AccountingWriteConflict) continue;
        failed++;
        await this.recordAutomationFailure(item, error);
      }
    }
    await this.closeExpiredPeriods();
    return { processed, failed };
  }

  /** Crée les périodes de l'année en cours et des années ayant des pièces en attente. */
  private async ensureCurrentPeriod() {
    const settings = await this.prisma.companySettings.findFirst({
      orderBy: { revision: 'desc' },
      select: { timeZone: true },
    });
    const year = Number(
      new Intl.DateTimeFormat('en', {
        timeZone: settings?.timeZone || DEFAULT_TIME_ZONE,
        year: 'numeric',
      }).format(new Date()),
    );
    const actor = await findAutomationActor(this.prisma);
    if (!actor) return;
    const pendingYears = await this.prisma.$queryRaw<{ year: number }[]>`
      SELECT DISTINCT EXTRACT(YEAR FROM date)::int AS year
      FROM "LedgerPendingSource"
      WHERE date IS NOT NULL
    `;
    const years = [...new Set([year, ...pendingYears.map((row) => row.year).filter(Number.isInteger)])].sort(
      (a, b) => a - b,
    );

    await this.transaction(actor.id, async (tx) => {
      await ensureSystemAccounting(tx, actor.id);
      for (const pendingYear of years) await ensurePeriodForYear(tx, actor.id, pendingYear);
      await ensureVatSettlements(tx, await companyToday(tx));
    });
  }

  private async closeExpiredPeriods(): Promise<void> {
    const actor = await findAutomationActor(this.prisma);
    if (!actor) return;
    const today = await companyToday(this.prisma);
    const periods = await this.prisma.ledgerPeriod.findMany({
      where: { closedAt: null, endsAt: { lt: today } },
      orderBy: [{ endsAt: 'asc' }, { startsAt: 'asc' }],
      select: { id: true },
    });
    for (const period of periods) {
      try {
        await this.transaction(actor.id, (tx) => closePeriod(tx, period.id, actor.id, 'automatic'));
      } catch (error) {
        if (error instanceof ConflictException) continue;
        throw error;
      }
    }
  }

  private async recordAutomationFailure(item: AutomationCandidate, error: unknown): Promise<void> {
    const key = { periodId: item.periodId, sourceType: item.type, sourceId: item.id };
    const lastError =
      error instanceof HttpException && [404, 409].includes(error.getStatus())
        ? error.message.slice(0, 500)
        : 'Échec technique de la comptabilisation automatique.';
    const nextAttemptAt = new Date(Date.now() + 5 * 60 * 1000);

    // A successful posting, configuration change or period closure must not leave a stale failure.
    // Retry serialization conflicts using a new snapshot, not the previous transaction.
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        await this.transaction(item.actorId, async (tx) => {
          await tx.$queryRaw`SELECT "periodId" FROM "LedgerAutomation" WHERE "periodId" = ${item.periodId}::uuid FOR UPDATE`;
          const config = await tx.ledgerAutomation.findUnique({ where: { periodId: item.periodId } });
          if (!config?.enabled || config.revision !== item.revision || config.actorId !== item.actorId)
            return;
          const period = await tx.ledgerPeriod.findUnique({ where: { id: item.periodId } });
          if (!period || period.closedAt) return;
          const existing = await tx.ledgerEntry.findUnique({
            where: { sourceType_sourceId: { sourceType: item.type, sourceId: item.id } },
          });
          if (existing?.postedAt) return;
          await tx.ledgerAutomationFailure.upsert({
            where: { periodId_sourceType_sourceId: key },
            create: { ...key, lastError, nextAttemptAt },
            update: { attempts: { increment: 1 }, lastError, nextAttemptAt },
          });
        });
        return;
      } catch (failure) {
        if (failure instanceof ForbiddenException) return;
        if (failure instanceof ConflictException && attempt < 2) continue;
        throw failure;
      }
    }
  }
}
