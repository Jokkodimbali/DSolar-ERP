import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ACCOUNTING, AccountingPort } from '../application/accounting.port';
import { LEDGER_AUTOMATION_BATCH_SIZE } from './ledger-automation.policy';

@Injectable()
export class LedgerAutomationWorker implements OnModuleInit, OnModuleDestroy {
  private static readonly idleDelayMs = 15_000;
  private static readonly backlogDelayMs = 1_000;
  private static readonly errorDelayMs = 30_000;
  private readonly logger = new Logger(LedgerAutomationWorker.name);
  private timer?: ReturnType<typeof setTimeout>;
  private active?: Promise<void>;
  private stopping = false;

  constructor(@Inject(ACCOUNTING) private readonly repository: AccountingPort) {}

  onModuleInit() {
    if (process.env.NODE_ENV === 'test' || process.env.LEDGER_AUTOMATION_WORKER === 'false') return;
    this.stopping = false;
    this.tick();
  }

  private tick() {
    if (this.active || this.stopping) return;
    let nextDelay = LedgerAutomationWorker.idleDelayMs;
    this.active = this.repository
      .runAutomaticCycle()
      .then((result) => {
        if (result.processed >= LEDGER_AUTOMATION_BATCH_SIZE)
          nextDelay = LedgerAutomationWorker.backlogDelayMs;
        if (result.failed)
          this.logger.warn('Pièces comptables en attente de régularisation : ' + result.failed);
      })
      .catch((error: unknown) => {
        nextDelay = LedgerAutomationWorker.errorDelayMs;
        const code = error instanceof Prisma.PrismaClientKnownRequestError ? ` (Prisma ${error.code})` : '';
        const detail =
          error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2010'
            ? [
                typeof error.meta?.code === 'string' ? `SQLSTATE ${error.meta.code}` : '',
                typeof error.meta?.message === 'string'
                  ? error.meta.message.replace(/[\r\n\s]+/g, ' ').slice(0, 300)
                  : '',
              ]
                .filter(Boolean)
                .join(': ')
                .replace(/^/, ' — ')
            : error instanceof Prisma.PrismaClientKnownRequestError &&
                error.code === 'P2028' &&
                typeof error.meta?.error === 'string'
              ? ` — ${error.meta.error.replace(/\s+/g, ' ').slice(0, 500)}`
              : '';
        this.logger.error('Échec du cycle comptable automatique.' + code + detail);
      })
      .finally(() => {
        this.active = undefined;
        if (this.stopping) return;
        this.timer = setTimeout(() => this.tick(), nextDelay);
        this.timer.unref();
      });
  }

  async onModuleDestroy() {
    this.stopping = true;
    if (this.timer) clearTimeout(this.timer);
    await this.active;
  }
}
