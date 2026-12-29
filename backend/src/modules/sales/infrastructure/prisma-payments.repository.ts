import { francs } from '../../../shared/french-money';
import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { assertActiveStoreAccess } from '../../../infrastructure/prisma/store-access';
import { enterCashPayment, lockCashSession } from '../../treasury/infrastructure/cash-payment-entry';
import { invoiceSettledOrder } from './order-invoicing';
import { reverseReconciledCashPayment } from '../../treasury/infrastructure/cash-payment-reversal';
import { summarizeOrderPayments } from '../domain/order-payment-summary';
import { PaymentsRepository, RecordPaymentInput } from '../application/payments.port';
import { SALES_TRANSACTION } from './sales-transaction';
import { retryWriteConflict } from '../../../infrastructure/prisma/retry-write-conflict';
import { assertCommercialOwner } from './commercial-scope';

@Injectable()
export class PrismaPaymentsRepository implements PaymentsRepository {
  constructor(private readonly prisma: PrismaService) {}

  private async assertOrderAccess(
    tx: Prisma.TransactionClient,
    order: { commercialId: string | null; lines: Array<{ storeId: string }> },
    actorId: string,
  ) {
    const stores = [...new Set(order.lines.map((line) => line.storeId))];
    await assertCommercialOwner(tx, actorId, order.commercialId);
    await assertActiveStoreAccess(tx, actorId, stores, 'Accès magasin refusé.');
  }

  private async refunded(tx: Prisma.TransactionClient, orderId: string): Promise<Prisma.Decimal> {
    const total = await tx.customerRefund.aggregate({ where: { orderId }, _sum: { amount: true } });
    return total._sum.amount ?? new Prisma.Decimal(0);
  }

  private async credited(tx: Prisma.TransactionClient, orderId: string): Promise<Prisma.Decimal> {
    const result = await tx.creditNote.aggregate({
      where: { invoice: { orderId, status: 'ISSUED' } },
      _sum: { amount: true },
    });
    return result._sum.amount ?? new Prisma.Decimal(0);
  }

  async list(orderId: string, actorId: string) {
    return this.prisma.$transaction(
      async (tx) => {
        const order = await tx.salesOrder.findUnique({
          where: { id: orderId },
          select: { commercialId: true, lines: { select: { storeId: true } } },
        });
        if (!order) throw new NotFoundException('Commande introuvable.');
        await this.assertOrderAccess(tx, order, actorId);
        return tx.payment.findMany({
          where: { orderId },
          orderBy: { installmentNumber: 'asc' },
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  allocationSnapshot(orderId: string, actorId: string) {
    return this.prisma.$transaction(
      async (tx) => {
        const order = await tx.salesOrder.findUnique({
          where: { id: orderId },
          select: { commercialId: true, lines: { select: { storeId: true } } },
        });
        if (!order) throw new NotFoundException('Commande introuvable.');
        await this.assertOrderAccess(tx, order, actorId);
        const [payments, invoices] = await Promise.all([
          tx.payment.findMany({
            where: { orderId },
            select: {
              id: true,
              installmentNumber: true,
              amount: true,
              reversals: { select: { amount: true } },
              allocations: { select: { id: true, invoiceId: true, amount: true } },
            },
            orderBy: { installmentNumber: 'asc' },
          }),
          tx.invoice.findMany({
            where: { orderId, status: 'ISSUED' },
            select: {
              id: true,
              number: true,
              totalTtc: true,
              creditNotes: { select: { amount: true } },
              allocations: { select: { id: true, paymentId: true, amount: true } },
            },
            orderBy: { number: 'asc' },
          }),
        ]);
        return { orderId, payments, invoices };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  summarySnapshot(orderId: string, actorId: string) {
    return this.prisma.$transaction(
      async (tx) => {
        const order = await tx.salesOrder.findUnique({
          where: { id: orderId },
          select: {
            status: true,
            paymentStatus: true,
            total: true,
            amountPaid: true,
            commercialId: true,
            lines: { select: { storeId: true } },
          },
        });
        if (!order) throw new NotFoundException('Commande introuvable.');
        await this.assertOrderAccess(tx, order, actorId);
        const payments = await tx.payment.findMany({
          where: { orderId },
          select: {
            id: true,
            installmentNumber: true,
            amount: true,
            method: true,
            receivedAt: true,
            reversals: { select: { amount: true, createdAt: true }, orderBy: { createdAt: 'asc' } },
          },
          orderBy: { installmentNumber: 'asc' },
        });
        return {
          orderId,
          orderStatus: order.status,
          paymentStatus: order.paymentStatus,
          total: order.total.toFixed(2),
          amountPaid: order.amountPaid.toFixed(2),
          creditTotal: (await this.credited(tx, orderId)).toFixed(2),
          refundTotal: (await this.refunded(tx, orderId)).toFixed(2),
          payments: payments.map((payment) => ({
            ...payment,
            amount: payment.amount.toFixed(2),
            reversals: payment.reversals.map((reversal) => ({
              ...reversal,
              amount: reversal.amount.toFixed(2),
            })),
          })),
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  async record(orderId: string, actorId: string, input: RecordPaymentInput) {
    return retryWriteConflict(() =>
      this.prisma.$transaction((tx) => this.recordWithin(tx, orderId, actorId, input), SALES_TRANSACTION),
    );
  }

  /** Encaissement dans la transaction de l’appelant, par exemple la validation d’un devis. */
  async recordWithin(
    tx: Prisma.TransactionClient,
    orderId: string,
    actorId: string,
    input: RecordPaymentInput,
  ) {
    await tx.$queryRaw`SELECT id FROM "SalesOrder" WHERE id = ${orderId}::uuid FOR UPDATE`;
    const order = await tx.salesOrder.findUnique({
      where: { id: orderId },
      include: {
        lines: { orderBy: { id: 'asc' } },
        payments: { include: { reversals: true }, orderBy: { installmentNumber: 'asc' } },
      },
    });
    if (!order) throw new NotFoundException('Commande introuvable.');
    const stores = [...new Set(order.lines.map((line) => line.storeId))];
    await this.assertOrderAccess(tx, order, actorId);
    if (!['CONFIRMED', 'PARTIALLY_DELIVERED', 'DELIVERED'].includes(order.status)) {
      throw new ConflictException('La commande doit être confirmée.');
    }
    const amount = new Prisma.Decimal(input.amount);
    if (!amount.isFinite() || !amount.greaterThan(0) || amount.decimalPlaces() > 2) {
      throw new ConflictException('Montant invalide.');
    }
    const previous = await tx.payment.findUnique({
      where: { idempotencyKey: input.idempotencyKey },
    });
    if (previous) {
      const reversalCount = await tx.paymentReversal.count({ where: { paymentId: previous.id } });
      if (reversalCount) throw new ConflictException('Encaissement contrepassé : nouvelle saisie requise.');
      if (
        previous.orderId !== orderId ||
        previous.receivedById !== actorId ||
        previous.method !== input.method ||
        previous.externalReference !== (input.externalReference ?? null) ||
        !previous.amount.equals(amount)
      ) {
        throw new ConflictException('Ce paiement a déjà été enregistré avec un contenu différent.');
      }
      return previous;
    }
    // Reversed installments retain their unique installment number: do not reuse slots silently.
    const activePayments = order.payments.filter((payment) => !payment.reversals?.length);
    if (order.paymentStatus === 'PAID' || activePayments.length >= 2) {
      throw new ConflictException(
        order.paymentStatus === 'PAID'
          ? 'Cette commande est déjà entièrement réglée.'
          : 'Deux encaissements actifs maximum par commande.',
      );
    }
    const credited = await this.credited(tx, orderId);
    const snapshot = summarizeOrderPayments({
      orderId,
      orderStatus: order.status,
      paymentStatus: order.paymentStatus,
      total: order.total.toFixed(2),
      amountPaid: order.amountPaid.toFixed(2),
      creditTotal: credited.toFixed(2),
      refundTotal: (await this.refunded(tx, orderId)).toFixed(2),
      payments: order.payments.map((payment) => ({
        ...payment,
        amount: payment.amount.toFixed(2),
        reversals: payment.reversals.map((reversal) => ({
          ...reversal,
          amount: reversal.amount.toFixed(2),
        })),
      })),
    });
    if (!snapshot.consistent)
      throw new ConflictException(
        'Les règlements ou avoirs historiques sont incohérents. Régularisez la commande avant tout encaissement.',
      );
    const remaining = order.total.minus(credited).minus(order.amountPaid);
    if (amount.greaterThan(remaining)) {
      throw new ConflictException('Montant supérieur au solde après avoirs : ' + francs(remaining) + '.');
    }
    if (activePayments.length === 1 && !amount.equals(remaining)) {
      throw new ConflictException(
        'La deuxième tranche doit être égale au solde de ' + francs(remaining) + '.',
      );
    }
    const nextPaid = order.amountPaid.plus(amount);
    const cashSessionId = await lockCashSession(tx, input.method, stores);
    const payment = await tx.payment.create({
      data: {
        orderId,
        receivedById: actorId,
        installmentNumber: order.payments.length + 1,
        amount,
        method: input.method,
        externalReference: input.externalReference,
        idempotencyKey: input.idempotencyKey,
      },
    });
    await tx.salesOrder.update({
      where: { id: orderId },
      data: {
        amountPaid: nextPaid,
        paymentStatus: nextPaid.equals(order.total) ? 'PAID' : 'PARTIALLY_PAID',
      },
    });
    await tx.auditLog.create({
      data: {
        actorId,
        action: 'PAYMENT_RECEIVED',
        entityType: 'Payment',
        entityId: payment.id,
        ...(stores.length === 1 ? { storeId: stores[0] } : {}),
        payload: {
          orderId,
          storeIds: stores,
          amount: amount.toString(),
          method: input.method,
          number: order.number,
          commercialId: order.commercialId,
        },
      },
    });
    if (cashSessionId) await enterCashPayment(tx, cashSessionId, payment, stores[0]!, actorId);
    if (nextPaid.plus(credited).gte(order.total)) await invoiceSettledOrder(tx, orderId, actorId);
    return payment;
  }

  async reverse(orderId: string, paymentId: string, actorId: string, reason: string) {
    const normalizedReason = reason.trim();
    if (normalizedReason.length < 10 || normalizedReason.length > 500) {
      throw new ConflictException('Un motif de contrepassation détaillé est obligatoire.');
    }
    return retryWriteConflict(() =>
      this.prisma.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT id FROM "SalesOrder" WHERE id = ${orderId}::uuid FOR UPDATE`;
          const order = await tx.salesOrder.findUnique({
            where: { id: orderId },
            include: { lines: { orderBy: { id: 'asc' } } },
          });
          if (!order) throw new NotFoundException('Commande introuvable.');
          const stores = [...new Set(order.lines.map((line) => line.storeId))];
          await this.assertOrderAccess(tx, order, actorId);
          const payment = await tx.payment.findFirst({
            where: { id: paymentId, orderId },
            include: { reversals: true, allocations: true },
          });
          if (!payment) throw new NotFoundException('Encaissement introuvable.');
          if (payment.allocations.length) {
            throw new ConflictException('Annuler les affectations comptables avant la contrepassation.');
          }
          if (payment.reversals.length) {
            throw new ConflictException('Encaissement déjà contrepassé.');
          }
          const laterActivePayments = await tx.payment.count({
            where: {
              orderId,
              installmentNumber: { gt: payment.installmentNumber },
              reversals: { none: {} },
            },
          });
          if (laterActivePayments) {
            throw new ConflictException('Contrepasser les versements ultérieurs avant celui-ci.');
          }
          if (await tx.customerRefund.count({ where: { orderId } }))
            throw new ConflictException(
              'Cette commande a déjà été remboursée après un retour : le règlement ne peut plus être annulé.',
            );
          if (order.amountPaid.lessThan(payment.amount)) {
            throw new ConflictException('Solde encaissé incohérent.');
          }
          await reverseReconciledCashPayment(tx, payment.id, actorId, normalizedReason);
          const reversal = await tx.paymentReversal.create({
            data: { paymentId, amount: payment.amount, reason: normalizedReason },
          });
          const amountPaid = order.amountPaid.minus(payment.amount);
          await tx.salesOrder.update({
            where: { id: orderId },
            data: {
              amountPaid,
              paymentStatus: amountPaid.equals(0)
                ? 'UNPAID'
                : amountPaid.equals(order.total)
                  ? 'PAID'
                  : 'PARTIALLY_PAID',
            },
          });
          await tx.auditLog.create({
            data: {
              actorId,
              action: 'PAYMENT_REVERSED',
              entityType: 'PaymentReversal',
              entityId: reversal.id,
              ...(stores.length === 1 ? { storeId: stores[0] } : {}),
              payload: {
                orderId,
                storeIds: stores,
                paymentId,
                number: order.number,
                commercialId: order.commercialId,
                amount: payment.amount.toString(),
                reason: normalizedReason,
              },
            },
          });
          return reversal;
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      ),
    );
  }

  async allocate(orderId: string, paymentId: string, invoiceId: string, actorId: string, amountText: string) {
    const amount = new Prisma.Decimal(amountText);
    if (!amount.isFinite() || !amount.greaterThan(0) || amount.decimalPlaces() > 2) {
      throw new ConflictException('Montant affecté invalide.');
    }
    return retryWriteConflict(() =>
      this.prisma.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT id FROM "SalesOrder" WHERE id = ${orderId}::uuid FOR UPDATE`;
          const order = await tx.salesOrder.findUnique({
            where: { id: orderId },
            include: { lines: { orderBy: { id: 'asc' } } },
          });
          if (!order) throw new NotFoundException('Commande introuvable.');
          const stores = [...new Set(order.lines.map((line) => line.storeId))];
          await this.assertOrderAccess(tx, order, actorId);
          const payment = await tx.payment.findFirst({
            where: { id: paymentId, orderId },
            include: { allocations: true, reversals: true },
          });
          if (!payment) throw new NotFoundException('Encaissement introuvable.');
          if (payment.reversals.length) throw new ConflictException('Encaissement contrepassé.');
          // Serialize allocations and credit notes on the same invoice row.
          await tx.$queryRaw`SELECT id FROM "Invoice" WHERE id = ${invoiceId}::uuid FOR UPDATE`;
          const invoice = await tx.invoice.findFirst({
            where: { id: invoiceId, orderId, status: 'ISSUED' },
            include: { allocations: true, creditNotes: true },
          });
          if (!invoice) {
            throw new ConflictException('Facture émise liée à la commande introuvable.');
          }
          const paymentAllocated = payment.allocations.reduce(
            (sum, allocation) => sum.plus(allocation.amount),
            new Prisma.Decimal(0),
          );
          const invoiceAllocated = invoice.allocations.reduce(
            (sum, allocation) => sum.plus(allocation.amount),
            new Prisma.Decimal(0),
          );
          if (amount.greaterThan(payment.amount.minus(paymentAllocated))) {
            throw new ConflictException('Affectation supérieure au montant disponible du règlement.');
          }
          const credited = invoice.creditNotes.reduce(
            (sum, note) => sum.plus(note.amount),
            new Prisma.Decimal(0),
          );
          if (amount.greaterThan(invoice.totalTtc.minus(invoiceAllocated).minus(credited))) {
            throw new ConflictException('Affectation supérieure au solde de la facture.');
          }
          if (payment.allocations.some((allocation) => allocation.invoiceId === invoiceId)) {
            throw new ConflictException('Règlement déjà affecté à cette facture.');
          }
          const allocation = await tx.paymentAllocation.create({
            data: { paymentId, invoiceId, amount },
          });
          await tx.auditLog.create({
            data: {
              actorId,
              action: 'PAYMENT_ALLOCATED',
              entityType: 'PaymentAllocation',
              entityId: allocation.id,
              ...(stores.length === 1 ? { storeId: stores[0] } : {}),
              payload: { orderId, storeIds: stores, paymentId, invoiceId, amount: amount.toString() },
            },
          });
          return allocation;
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      ),
    );
  }
  async cancelAllocation(
    orderId: string,
    paymentId: string,
    allocationId: string,
    actorId: string,
    reason: string,
  ) {
    const normalizedReason = reason.trim();
    if (normalizedReason.length < 10 || normalizedReason.length > 500) {
      throw new ConflictException('Un motif détaillé de désaffectation est obligatoire.');
    }
    return retryWriteConflict(() =>
      this.prisma.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT id FROM "SalesOrder" WHERE id = ${orderId}::uuid FOR UPDATE`;
          const order = await tx.salesOrder.findUnique({
            where: { id: orderId },
            include: { lines: { orderBy: { id: 'asc' } } },
          });
          if (!order) throw new NotFoundException('Commande introuvable.');
          const stores = [...new Set(order.lines.map((line) => line.storeId))];
          await this.assertOrderAccess(tx, order, actorId);
          const allocation = await tx.paymentAllocation.findFirst({
            where: { id: allocationId, paymentId, payment: { orderId } },
            select: { id: true, invoiceId: true, amount: true },
          });
          if (!allocation) throw new NotFoundException('Affectation introuvable.');
          await tx.$queryRaw`SELECT id FROM "Invoice" WHERE id = ${allocation.invoiceId}::uuid FOR UPDATE`;
          const deleted = await tx.paymentAllocation.deleteMany({
            where: { id: allocationId, paymentId },
          });
          if (deleted.count !== 1) throw new ConflictException('Affectation déjà annulée.');
          await tx.auditLog.create({
            data: {
              actorId,
              action: 'PAYMENT_ALLOCATION_CANCELLED',
              entityType: 'PaymentAllocation',
              entityId: allocation.id,
              ...(stores.length === 1 ? { storeId: stores[0] } : {}),
              payload: {
                orderId,
                storeIds: stores,
                paymentId,
                invoiceId: allocation.invoiceId,
                amount: allocation.amount.toString(),
                reason: normalizedReason,
              },
            },
          });
          return { id: allocation.id, cancelled: true };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      ),
    );
  }
}
