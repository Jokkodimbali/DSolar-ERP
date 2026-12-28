import { francs } from '../../../shared/french-money';
import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { Prisma, type PaymentMethod } from '@prisma/client';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { aggregateCents, moneyText } from '../domain/ledger-policy';
import { vatDueBefore } from '../domain/vat-position';
import { companyToday } from '../infrastructure/ledger-context';
import { loadVatHistory } from '../infrastructure/vat-history';

export interface NewVatPayment {
  amount: string;
  method: PaymentMethod;
  reference: string;
  operationKey: string;
}

/** Versement à l'État de la TVA liquidée sur les mois terminés. */
@Injectable()
export class VatPaymentService {
  constructor(private readonly prisma: PrismaService) {}

  async pay(input: NewVatPayment, actorId: string) {
    const reference = input.reference.trim();
    if (!/^\d{1,16}(\.\d{1,2})?$/.test(input.amount) || aggregateCents(input.amount) <= 0n || !reference)
      throw new BadRequestException('Indiquez le montant et la référence du versement.');
    return this.prisma.$transaction(
      async (tx) => {
        const previous = await tx.vatPayment.findUnique({ where: { operationKey: input.operationKey } });
        if (previous) {
          if (!previous.amount.eq(input.amount) || previous.reference !== reference)
            throw new ConflictException('Clé opération déjà utilisée.');
          return previous;
        }
        const today = await companyToday(tx);
        const history = await loadVatHistory(tx, today);
        const payments = await tx.vatPayment.findMany();
        const paid = payments.reduce((sum, row) => sum + aggregateCents(row.amount.toFixed(2)), 0n);
        const outstanding = vatDueBefore(history, today.toISOString().slice(0, 7)) - paid;
        if (aggregateCents(input.amount) > outstanding)
          throw new ConflictException(
            `Le versement dépasse la TVA restant due (${francs(moneyText(outstanding > 0n ? outstanding : 0n))}).`,
          );
        const payment = await tx.vatPayment.create({
          data: {
            amount: new Prisma.Decimal(input.amount),
            method: input.method,
            reference,
            operationKey: input.operationKey,
            paidBy: actorId,
          },
        });
        await tx.auditLog.create({
          data: {
            actorId,
            action: 'VAT_PAYMENT_RECORDED',
            entityType: 'VatPayment',
            entityId: payment.id,
            payload: { amount: input.amount, reference },
          },
        });
        return payment;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }
}
