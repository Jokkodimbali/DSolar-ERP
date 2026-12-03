import type { ListCriteria } from '../../../shared/pagination';
import type { CompanyDocumentBrand } from '../../../shared/company-document-brand';
export const STOCK_COUNT_REPOSITORY = Symbol('STOCK_COUNT_REPOSITORY');

export interface CountLineInput {
  productId: string;
  counted: string;
  reason?: string;
}

export interface StockCountRepository {
  list(storeId: string, actorId: string, query: ListCriteria): Promise<unknown>;
  start(storeId: string, actorId: string): Promise<unknown>;
  get(id: string, actorId: string, query?: ListCriteria): Promise<unknown>;
  exportData(id: string, actorId: string): Promise<InventoryCountExportData>;
  record(id: string, actorId: string, lines: CountLineInput[]): Promise<unknown>;
  validate(id: string, actorId: string): Promise<unknown>;
  cancel(id: string, actorId: string): Promise<unknown>;
}

export interface InventoryCountExportData {
  session: {
    id: string;
    storeName: string;
    status: string;
    startedAt: Date;
    validatedAt: Date | null;
  };
  company: CompanyDocumentBrand;
  totals: {
    totalLines: number;
    countedLines: number;
    expectedValue: string;
    countedValue: string;
    unpricedLines: number;
  };
  lines: {
    productId: string;
    sku: string;
    name: string;
    unit: string;
    expected: string;
    counted: string | null;
    difference: string | null;
    unitCost: string | null;
    costSource: string | null;
    costEffectiveAt: Date | null;
    expectedValue: string | null;
    countedValue: string | null;
    reason: string | null;
  }[];
}
