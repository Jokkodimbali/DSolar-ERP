import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ACCOUNTING, AccountingPort } from '../application/accounting.port';

@Injectable()
export class LedgerAutomationWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(LedgerAutomationWorker.name);
  private timer?: ReturnType<typeof setInterval>;
  private active?: Promise<void>;

  constructor(@Inject(ACCOUNTING) private readonly repository: AccountingPort) {}

  onModuleInit() {
    if (process.env.NODE_ENV === 'test' || process.env.LEDGER_AUTOMATION_WORKER === 'false') return;
    this.timer = setInterval(() => this.tick(), 60000);
    this.timer.unref();
    this.tick();
  }

  private tick() {
    if (this.active) return;
    this.active = this.repository
      .runAutomaticCycle()
      .then((result) => {
        if (result.failed)
          this.logger.warn('Pièces comptables en attente de régularisation : ' + result.failed);
      })
      .catch((error: unknown) => {
        const code =
          error instanceof Prisma.PrismaClientKnownRequestError ? ` (Prisma ${error.code})` : '';
        const detail =
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2028' &&
          typeof error.meta?.error === 'string'
            ? ` — ${error.meta.error.replace(/\s+/g, ' ').slice(0, 500)}`
            : '';
        this.logger.error('Échec du cycle comptable automatique.' + code + detail);
      })
      .finally(() => {
        this.active = undefined;
      });
  }

  async onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
    await this.active;
  }
}
