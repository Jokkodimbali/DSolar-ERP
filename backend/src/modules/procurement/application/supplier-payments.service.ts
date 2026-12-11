import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { validCashAmount } from '../../treasury/domain/cash-amount';
import { NewSupplierPayment, SUPPLIER_PAYMENTS, SupplierPaymentsPort } from './supplier-payments.port';

@Injectable()
export class SupplierPaymentsService {
  constructor(@Inject(SUPPLIER_PAYMENTS) private readonly payments: SupplierPaymentsPort) {}

  pay(supplierId: string, invoiceId: string, input: NewSupplierPayment, actorId: string) {
    if (!validCashAmount(input.amount, false, false))
      throw new BadRequestException('Le montant du paiement doit être positif.');
    return this.payments.pay(
      supplierId,
      invoiceId,
      { ...input, reference: input.reference?.trim() || undefined },
      actorId,
    );
  }

  reverse(supplierId: string, invoiceId: string, paymentId: string, reason: string, actorId: string) {
    const text = reason.trim();
    if (!text) throw new BadRequestException('Indiquez le motif de l’annulation.');
    return this.payments.reverse(supplierId, invoiceId, paymentId, text, actorId);
  }
}
