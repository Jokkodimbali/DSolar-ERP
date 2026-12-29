import { retryWriteConflict } from '../../../infrastructure/prisma/retry-write-conflict';
import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { recordDrawerMovement } from '../../treasury/infrastructure/cash-drawer-movement';
import { NewSupplierPayment, SupplierPaymentsPort } from '../application/supplier-payments.port';
import { loadSupplierSettlement } from './supplier-settlement-query';
import { francs } from '../../../shared/french-money';
import { conflictMessage } from '../../../shared/unique-conflict';

@Injectable()
export class PrismaSupplierPaymentsRepository implements SupplierPaymentsPort {
  constructor(private readonly prisma: PrismaService) {}

  private async transaction<T>(work: (tx: Prisma.TransactionClient) => Promise<T>) {
    try {
      return await retryWriteConflict(() =>
        this.prisma.$transaction(work, {
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        }),
      );
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && ['P2002', 'P2034'].includes(error.code))
        throw new ConflictException(conflictMessage(error));
      throw error;
    }
  }

  pay(supplierId: string, invoiceId: string, input: NewSupplierPayment, actorId: string) {
    return this.transaction(async (tx) => {
      const amount = new Prisma.Decimal(input.amount);
      const previous = await tx.supplierPayment.findUnique({
        where: { operationKey: input.operationKey },
      });
      if (previous) {
        if (
          previous.invoiceId !== invoiceId ||
          previous.method !== input.method ||
          !previous.amount.eq(amount)
        )
          throw new ConflictException('Clé opération déjà utilisée.');
        return previous;
      }
      if (input.method === 'CASH' ? !input.sessionId : !!input.sessionId || !input.reference)
        throw new ConflictException(
          'Choisissez une caisse ouverte pour les espèces, sinon indiquez la référence du paiement.',
        );

      const { rows, settlement } = await loadSupplierSettlement(tx, supplierId);
      const invoice = rows.find((row) => row.id === invoiceId);
      const state = settlement.invoices.get(invoiceId);
      if (!invoice || !state) throw new NotFoundException('Facture fournisseur introuvable.');
      if (amount.gt(state.remaining))
        throw new ConflictException(`Le paiement dépasse le reste à payer (${francs(state.remaining)}).`);

      const cash =
        input.method === 'CASH' && input.sessionId
          ? await recordDrawerMovement(tx, {
              sessionId: input.sessionId,
              amount: amount.negated(),
              actorId,
              reason: 'Paiement fournisseur',
            })
          : null;
      const payment = await tx.supplierPayment.create({
        data: {
          invoiceId,
          amount,
          method: input.method,
          reference: input.reference || null,
          operationKey: input.operationKey,
          paidBy: actorId,
          cashMovementId: cash?.movement.id,
        },
      });
      await this.audit(tx, actorId, 'SUPPLIER_PAYMENT_RECORDED', payment.id, cash?.storeId, {
        supplierId,
        invoice: invoice.reference,
        amount: amount.toFixed(2),
        method: input.method,
      });
      return payment;
    });
  }

  reverse(supplierId: string, invoiceId: string, paymentId: string, reason: string, actorId: string) {
    return this.transaction(async (tx) => {
      const payment = await tx.supplierPayment.findFirst({
        where: { id: paymentId, invoiceId, invoice: { supplierId } },
        include: { cashMovement: { include: { session: true } } },
      });
      if (!payment) throw new NotFoundException('Paiement fournisseur introuvable.');
      if (payment.reversedAt) throw new ConflictException('Ce paiement est déjà annulé.');

      let cash: Awaited<ReturnType<typeof recordDrawerMovement>> | null = null;
      if (payment.method === 'CASH') {
        if (!payment.cashMovement) throw new ConflictException('Mouvement initial introuvable.');
        const open = await tx.cashSession.findFirst({
          where: { registerId: payment.cashMovement.session.registerId, closedAt: null },
        });
        if (!open) throw new ConflictException('Ouvrir la caisse d’origine pour annuler ce paiement.');
        cash = await recordDrawerMovement(tx, {
          sessionId: open.id,
          amount: payment.amount,
          actorId,
          reason: 'Annulation de paiement fournisseur',
          reversalOfId: payment.cashMovement.id,
        });
      }
      const reversed = await tx.supplierPayment.update({
        where: { id: paymentId },
        data: {
          reversedAt: new Date(),
          reversedBy: actorId,
          reversalReason: reason,
          reversalMovementId: cash?.movement.id,
        },
      });
      await this.audit(tx, actorId, 'SUPPLIER_PAYMENT_REVERSED', paymentId, cash?.storeId, {
        supplierId,
        amount: payment.amount.toFixed(2),
        reason,
      });
      return reversed;
    });
  }

  private audit(
    tx: Prisma.TransactionClient,
    actorId: string,
    action: string,
    entityId: string,
    storeId: string | undefined,
    payload: Prisma.InputJsonObject,
  ) {
    return tx.auditLog.create({
      data: { actorId, action, entityId, storeId, entityType: 'SupplierPayment', payload },
    });
  }
}
