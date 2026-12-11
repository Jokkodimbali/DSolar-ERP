import { PostingLine } from '../domain/ledger-policy';
import type { buildFinancialStatements } from '../domain/financial-statements';
import type { SyscohadaStatements } from '../domain/syscohada-statements';

export const ACCOUNTING = Symbol('ACCOUNTING');

export interface PostingInput {
  journalId: string;
  periodId: string;
  date: string;
  description: string;
  operationKey: string;
  lines: PostingLine[];
}

export interface StockOpeningLineInput {
  storeCode: string;
  productSku: string;
  quantity: string;
  value: string;
}

export interface AccountingExportData {
  period: { id: string; name: string; startsAt: Date; endsAt: Date; closedAt: Date | null };
  company: {
    name: string;
    legalName: string;
    legalForm: string;
    taxId: string;
    registrationNumber: string;
    address: string;
    phone: string;
    email: string;
    website: string;
    footer: string;
    timeZone: string;
    logo: { data: Uint8Array; mimeType: string } | null;
  };
  statements: ReturnType<typeof buildFinancialStatements> & {
    syscohada: SyscohadaStatements;
    provisional: boolean;
    pendingSources: string;
    unpostedEntries: number;
    priorOpenPeriods: number;
    coverage: {
      checked: boolean;
      unvaluedStockItems: string;
      cashVarianceSessions: string;
      unreconciledSuspenseBalance: string;
    };
  };
  balance: {
    rows: { code: string; name: string; debit: string; credit: string; balance: string }[];
    debit: string;
    credit: string;
    balanced: boolean;
  };
  entries: {
    date: Date;
    journalCode: string;
    journalName: string;
    description: string;
    sourceType: string | null;
    lines: { accountCode: string; accountName: string; debit: string; credit: string }[];
  }[];
}

export interface AccountingPort {
  pending(periodId: string, actor: string): Promise<unknown>;
  statements(periodId: string, actor: string): Promise<unknown>;
  automation(periodId: string, actor: string): Promise<unknown>;
  runAutomaticCycle(): Promise<{ processed: number; failed: number }>;
  workspace(actor: string, periodId?: string): Promise<unknown>;
  reverse(
    id: string,
    periodId: string,
    date: string,
    reason: string,
    key: string,
    actor: string,
  ): Promise<unknown>;
  entries(periodId: string, actor: string, accountId?: string, cursor?: string): Promise<unknown>;
  trialBalance(periodId: string, actor: string): Promise<unknown>;
  exportData(periodId: string, actor: string): Promise<AccountingExportData>;
  importOpeningStock(
    effectiveAt: string,
    reference: string,
    lines: StockOpeningLineInput[],
    actor: string,
  ): Promise<unknown>;
}
