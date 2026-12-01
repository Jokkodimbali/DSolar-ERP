import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { calendarDate } from '../domain/ledger-policy';
import { ACCOUNTING, AccountingPort } from './accounting.port';

@Injectable()
export class AccountingService {
  constructor(@Inject(ACCOUNTING) private readonly repository: AccountingPort) {}

  private text(value: string, max: number) {
    if (typeof value !== 'string' || !value.trim() || value.trim().length > max)
      throw new BadRequestException('Texte invalide.');
    return value.trim();
  }

  private validate(work: () => void) {
    try {
      work();
    } catch (error) {
      throw new BadRequestException(error instanceof Error ? error.message : 'Données invalides.');
    }
  }

  pending(periodId: string, actor: string) {
    return this.repository.pending(periodId, actor);
  }

  statements(periodId: string, actor: string) {
    return this.repository.statements(periodId, actor);
  }

  automation(periodId: string, actor: string) {
    return this.repository.automation(periodId, actor);
  }

  setup(actor: string) {
    return this.repository.setup(actor);
  }

  workspace(actor: string, periodId?: string) {
    return this.repository.workspace(actor, periodId);
  }

  reverse(id: string, periodId: string, date: string, reason: string, key: string, actor: string) {
    this.validate(() => {
      calendarDate(date);
    });
    return this.repository.reverse(id, periodId, date, this.text(reason, 500), key, actor);
  }

  entries(periodId: string, actor: string, accountId?: string, cursor?: string) {
    return this.repository.entries(periodId, actor, accountId, cursor);
  }

  trialBalance(periodId: string, actor: string) {
    return this.repository.trialBalance(periodId, actor);
  }

  exportData(periodId: string, actor: string) {
    return this.repository.exportData(periodId, actor);
  }
}
