import type { PaymentMethod } from '@prisma/client';

export const SUPPLIER_PAYMENTS = Symbol('SUPPLIER_PAYMENTS');

export interface NewSupplierPayment {
  amount: string;
  method: PaymentMethod;
  sessionId?: string;
  reference?: string;
  operationKey: string;
}

export interface SupplierPaymentsPort {
  pay(supplierId: string, invoiceId: string, input: NewSupplierPayment, actorId: string): Promise<unknown>;
  reverse(
    supplierId: string,
    invoiceId: string,
    paymentId: string,
    reason: string,
    actorId: string,
  ): Promise<unknown>;
}
