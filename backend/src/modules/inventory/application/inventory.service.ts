import type { ListCriteria } from '../../../shared/pagination';
import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { INVENTORY_REPOSITORY, InventoryRepository, StockAdjustment, StockSearch } from './inventory.port';
import { CompanySettingsService } from '../../settings/application/company-settings.service';

const toMilliunits = (value: string): bigint => {
  const negative = value.startsWith('-');
  const unsigned = negative ? value.slice(1) : value;
  const [integer, fraction = ''] = unsigned.split('.');
  const magnitude = BigInt(integer) * 1000n + BigInt((fraction + '000').slice(0, 3));
  return negative ? -magnitude : magnitude;
};

@Injectable()
export class InventoryService {
  constructor(
    @Inject(INVENTORY_REPOSITORY) private readonly repository: InventoryRepository,
    private readonly settings: CompanySettingsService,
  ) {}
  movements(storeId: string, actorId: string, query: ListCriteria) {
    return this.repository.movements(storeId, actorId, query);
  }
  searchStock(storeId: string, actorId: string, query: StockSearch) {
    return this.repository.searchStock(storeId, actorId, query);
  }
  listStoreStock(storeId: string, actorId: string) {
    return this.repository.listStoreStock(storeId, actorId);
  }
  assignProductsToStore(storeId: string, productIds: string[], actorId: string) {
    if (!productIds.length || productIds.length > 100 || new Set(productIds).size !== productIds.length)
      throw new BadRequestException('Sélectionnez entre 1 et 100 produits différents.');
    return this.repository.assignProductsToStore(storeId, productIds, actorId);
  }
  stockSummary(storeId: string, actorId: string) {
    return this.repository.stockSummary(storeId, actorId);
  }
  async stockAlerts(storeId: string, actorId: string, query: ListCriteria = {}) {
    const { lowStockThreshold } = await this.settings.applicationPreferences();
    const threshold = String(lowStockThreshold);
    if (!/^(?:0|[1-9]\d{0,12})(?:\.\d{1,3})?$/.test(threshold)) {
      throw new BadRequestException('Seuil de stock invalide : trois décimales maximum.');
    }
    const page = await this.repository.stockAlerts(storeId, actorId, threshold, query);
    return {
      storeId,
      threshold,
      criticalCount: page.criticalCount,
      items: page.items.map((item) => ({
        ...item,
        severity: toMilliunits(item.available) <= 0n ? 'OUT_OF_STOCK' : 'LOW_STOCK',
      })),
      pagination: page.pagination,
    };
  }
  balance(storeId: string, productId: string, actorId: string) {
    return this.repository.getBalance(storeId, productId, actorId);
  }
  adjust(input: StockAdjustment) {
    if (!/^(?:0|[1-9]\d{0,14})(?:\.\d{1,3})?$/.test(input.quantity) || Number(input.quantity) <= 0) {
      throw new BadRequestException(
        'La quantité doit être strictement positive avec trois décimales maximum.',
      );
    }
    if (!input.reason.trim() || input.reason.trim().length < 5) {
      throw new BadRequestException('Une justification de cinq caractères minimum est obligatoire.');
    }
    return this.repository.adjust({ ...input, reason: input.reason.trim() });
  }
}
