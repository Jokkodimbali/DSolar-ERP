import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { calendarDate } from '../domain/ledger-policy';
import { ACCOUNTING, AccountingPort, StockOpeningLineInput } from './accounting.port';
import { validWholeQuantity } from '../../inventory/domain/stock-quantity';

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

  importOpeningStock(effectiveAt: string, reference: string, lines: StockOpeningLineInput[], actor: string) {
    this.validate(() => {
      calendarDate(effectiveAt);
      if (!Array.isArray(lines) || lines.length < 1 || lines.length > 10000)
        throw new Error('L’import doit contenir entre 1 et 10 000 lignes.');
      for (const line of lines) {
        this.text(line.storeCode, 30);
        this.text(line.productSku, 80);
        if (!validWholeQuantity(line.quantity, true))
          throw new Error('Quantité invalide : nombre entier attendu.');
        if (!/^\d{1,16}(\.\d{1,2})?$/.test(line.value)) throw new Error('Valeur invalide.');
      }
    });
    return this.repository.importOpeningStock(effectiveAt, this.text(reference, 100), lines, actor);
  }
}
