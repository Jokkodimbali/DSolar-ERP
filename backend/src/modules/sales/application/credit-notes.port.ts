import type { PaymentMethod } from '@prisma/client';
import { CreditAllocation } from '../domain/credit-tax';

export const CREDIT_NOTES_REPOSITORY = Symbol('CREDIT_NOTES_REPOSITORY');

export interface CustomerReturnInput {
  operationKey: string;
  reason: string;
  lines: { invoiceLineId: string; quantity: string }[];
  restock: boolean;
  refundMethod?: PaymentMethod;
}

export interface CreditNotesRepository {
  returnOptions(invoiceId: string, actorId: string): Promise<unknown>;
  customerReturn(invoiceId: string, actorId: string, input: CustomerReturnInput): Promise<unknown>;
  preview(invoiceId: string, actorId: string, lines: CreditAllocation[]): Promise<unknown>;
  list(invoiceId: string, actorId: string): Promise<unknown[]>;
  issue(
    invoiceId: string,
    actorId: string,
    amount: string,
    reason: string,
    lines?: CreditAllocation[],
    operationKey?: string,
  ): Promise<unknown>;
}
