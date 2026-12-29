import type { PaymentMethod } from '@prisma/client';

/** Encaissement demandé à la validation d’un devis : tout, ou la première de deux tranches. */
export interface ValidationPayment {
  mode: 'FULL' | 'PARTIAL';
  method: PaymentMethod;
  amount?: string;
  /** Date promise pour le solde (AAAA-MM-JJ). */
  balanceDueAt?: string;
}

export const ORDERS_REPOSITORY = Symbol('ORDERS_REPOSITORY');

export interface OrdersRepository {
  list(actorId: string): Promise<unknown[]>;
  find(id: string, actorId: string): Promise<unknown | null>;
  convert(proformaId: string, actorId: string): Promise<unknown>;
  confirm(id: string, actorId: string): Promise<unknown>;
  validate(
    proformaId: string,
    actorId: string,
    payment?: ValidationPayment,
    seenLineIds?: string[],
  ): Promise<unknown>;
  cancel(id: string, actorId: string): Promise<unknown>;
}
