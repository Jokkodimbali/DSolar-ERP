import type { ListCriteria } from '../../../shared/pagination';
import type { ExpenseProofMimeType } from './expense-proof-validation';

export interface ExpenseCriteria extends ListCriteria {
  storeId?: string;
  status?: 'DRAFT' | 'APPROVED' | 'PAID' | 'CANCELLED' | 'REFUNDED';
}

export const EXPENSES = Symbol('EXPENSES');
export type ExpenseMethod = 'CASH' | 'BANK_TRANSFER' | 'CHEQUE' | 'MOBILE_MONEY' | 'OTHER';

export interface NewExpense {
  storeId: string;
  categoryId: string;
  description: string;
  amount: string;
  /** TVA déductible comprise dans le montant TTC. */
  taxAmount?: string;
  operationKey: string;
}

export interface ExpensePayment {
  method: ExpenseMethod;
  sessionId?: string;
  reference?: string;
}

export interface ExpenseProofMetadata {
  id: string;
  expenseId: string;
  fileName: string;
  mimeType: ExpenseProofMimeType;
  sizeBytes: number;
  uploadedAt: Date;
}

export interface ExpenseProofCreateInput {
  fileName: string;
  mimeType: ExpenseProofMimeType;
  sizeBytes: number;
  sha256: string;
  data: Uint8Array;
}

export interface ExpenseProofFile extends ExpenseProofMetadata {
  sha256: string;
  data: Uint8Array;
}

export interface ExpensesPort {
  categories(actor: string): Promise<unknown>;
  createCategory(name: string, actor: string): Promise<unknown>;
  renameCategory(id: string, name: string, actor: string): Promise<unknown>;
  list(actor: string, storeId?: string): Promise<unknown>;
  search(actor: string, query: ExpenseCriteria): Promise<unknown>;
  create(input: NewExpense, actor: string, proof?: ExpenseProofCreateInput): Promise<unknown>;
  approve(id: string, actor: string): Promise<unknown>;
  pay(id: string, input: ExpensePayment, actor: string): Promise<unknown>;
  cancel(id: string, reason: string, actor: string): Promise<unknown>;
  refund(id: string, reason: string, actor: string): Promise<unknown>;
  summary(actor: string, storeId?: string): Promise<unknown>;
  proofs(expenseId: string, actor: string): Promise<ExpenseProofMetadata[]>;
  proofForDownload(expenseId: string, proofId: string, actor: string): Promise<ExpenseProofFile | null>;
}
