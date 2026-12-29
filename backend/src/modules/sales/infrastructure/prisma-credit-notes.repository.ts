import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PaymentMethod, Prisma } from '@prisma/client';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { nextDocumentNumber } from './document-numbering';
import {
  accessibleActiveStoreIds,
  assertActiveStoreAccess,
} from '../../../infrastructure/prisma/store-access';
import { inEntryOrder } from '../domain/line-order';
import { allocateCredit, CreditAllocation } from '../domain/credit-tax';
import { CreditNotesRepository, CustomerReturnInput } from '../application/credit-notes.port';
import { returnableQuantity, returnNetAmount } from '../domain/customer-return';
import { INSTALLATION_PRODUCT_ID } from '../domain/installation';
import { recordDrawerMovement } from '../../treasury/infrastructure/cash-drawer-movement';
import { francs } from '../../../shared/french-money';
import { retryWriteConflict } from '../../../infrastructure/prisma/retry-write-conflict';
import { assertCommercialOwner, commercialScope } from './commercial-scope';

@Injectable()
export class PrismaCreditNotesRepository implements CreditNotesRepository {
  constructor(private readonly prisma: PrismaService) {}

  list(invoiceId: string, actorId: string) {
    return this.prisma.$transaction(
      async (tx) => {
        const storeIds = await accessibleActiveStoreIds(tx, actorId);
        const scope = await commercialScope(tx, actorId);
        if (!storeIds.length) return [];
        return tx.creditNote.findMany({
          where: {
            invoiceId,
            invoice: { ...scope, order: { lines: { some: {}, every: { storeId: { in: storeIds } } } } },
          },
          include: { lines: { orderBy: { id: 'asc' } } },
          orderBy: { issuedAt: 'desc' },
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  private async context(tx: Prisma.TransactionClient, invoiceId: string, actorId: string) {
    const invoice = await tx.invoice.findUnique({
      where: { id: invoiceId },
      include: {
        creditNotes: { include: { lines: { orderBy: { id: 'asc' } } } },
        lines: { orderBy: { id: 'asc' } },
        allocations: true,
        order: { include: { lines: { orderBy: { id: 'asc' } } } },
      },
    });
    if (!invoice) throw new NotFoundException('Facture introuvable.');
    await assertCommercialOwner(tx, actorId, invoice.commercialId);
    if (!invoice.order) throw new ForbiddenException('Accès magasin refusé.');
    const stores = [...new Set(invoice.order.lines.map((line) => line.storeId))];
    await assertActiveStoreAccess(tx, actorId, stores, 'Accès magasin refusé.');
    if (invoice.status !== 'ISSUED') {
      throw new ConflictException('Seule une facture émise peut faire l’objet d’un avoir.');
    }
    const credited = invoice.creditNotes.reduce((sum, note) => sum.plus(note.amount), new Prisma.Decimal(0));
    const allocated = invoice.allocations.reduce(
      (sum, allocation) => sum.plus(allocation.amount),
      new Prisma.Decimal(0),
    );
    const available = invoice.totalTtc
      .minus(credited)
      .minus(Prisma.Decimal.max(allocated, invoice.order.amountPaid));

    return { invoice, order: invoice.order, stores, available };
  }

  private calculate(
    invoice: Awaited<ReturnType<PrismaCreditNotesRepository['context']>>['invoice'],
    lines: CreditAllocation[],
    amount?: string,
  ) {
    if (invoice.creditNotes.some((note) => !note.lines.length))
      throw new ConflictException('Avoir historique sans détail : régularisation préalable requise.');
    try {
      return allocateCredit(
        invoice.lines.map((line) => {
          const prior = invoice.creditNotes
            .flatMap((note) => note.lines)
            .filter((item) => item.invoiceLineId === line.id);
          return {
            id: line.id,
            total: line.lineTotal.toFixed(2),
            tax: line.taxAmount.toFixed(2),
            priorNet: prior.reduce((sum, item) => sum.plus(item.netAmount), new Prisma.Decimal(0)).toFixed(2),
            priorTax: prior.reduce((sum, item) => sum.plus(item.taxAmount), new Prisma.Decimal(0)).toFixed(2),
          };
        }),
        lines,
        amount,
      );
    } catch (error) {
      throw new ConflictException(error instanceof Error ? error.message : 'Ventilation invalide.');
    }
  }

  preview(invoiceId: string, actorId: string, lines: CreditAllocation[]) {
    return this.prisma.$transaction(
      async (tx) => {
        const { invoice, available } = await this.context(tx, invoiceId, actorId);
        const detail = this.calculate(invoice, lines);
        const amount = new Prisma.Decimal(detail.netAmount).plus(detail.taxAmount);
        if (amount.greaterThan(available))
          throw new ConflictException('Avoir supérieur au solde non encaissé de la facture.');
        return { invoiceId, amount: amount.toFixed(2), available: available.toFixed(2), ...detail };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  async issue(
    invoiceId: string,
    actorId: string,
    amountText: string,
    reason: string,
    lines?: CreditAllocation[],
    operationKey?: string,
  ) {
    if (!/^(?:0|[1-9]\d{0,15})(?:\.\d{1,2})?$/.test(amountText))
      throw new ConflictException('Montant de l’avoir invalide.');
    const amount = new Prisma.Decimal(amountText);
    const normalizedReason = reason.trim();
    if (!amount.isFinite() || !amount.greaterThan(0) || amount.decimalPlaces() > 2) {
      throw new ConflictException('Montant de l’avoir invalide.');
    }
    if (normalizedReason.length < 10 || normalizedReason.length > 500) {
      throw new ConflictException('Un motif détaillé est obligatoire.');
    }
    return retryWriteConflict(() =>
      this.prisma.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT o.id FROM "SalesOrder" o JOIN "Invoice" i ON i."orderId" = o.id WHERE i.id = ${invoiceId}::uuid FOR UPDATE OF o`;
          await tx.$queryRaw`SELECT id FROM "Invoice" WHERE id = ${invoiceId}::uuid FOR UPDATE`;
          const { invoice, order, stores, available } = await this.context(tx, invoiceId, actorId);
          if (operationKey) {
            const existing = await tx.creditNote.findUnique({
              where: { operationKey },
              include: { lines: { orderBy: { id: 'asc' } } },
            });
            if (existing) {
              if (
                existing.invoiceId !== invoiceId ||
                !existing.amount.eq(amount) ||
                existing.reason !== normalizedReason ||
                existing.lines.length !== (lines?.length ?? 0) ||
                (lines &&
                  (new Set(lines.map((line) => line.invoiceLineId)).size !== lines.length ||
                    !lines.every((line) =>
                      existing.lines.some(
                        (saved) =>
                          saved.invoiceLineId === line.invoiceLineId && saved.netAmount.eq(line.netAmount),
                      ),
                    )))
              )
                throw new ConflictException('Clé d’avoir déjà utilisée avec des données différentes.');
              return existing;
            }
          }
          if (amount.greaterThan(available)) {
            throw new ConflictException(
              'Avoir supérieur au solde non encaissé de la facture. Régularisez les règlements avant de créer cet avoir.',
            );
          }
          let detail: ReturnType<typeof allocateCredit> | undefined;
          if (lines) {
            detail = this.calculate(invoice, lines, amount.toFixed(2));
          } else if (
            invoice.creditNotes.some((note) => note.lines.length) ||
            (invoice.totalTax.gt(0) && !amount.eq(invoice.totalTtc))
          ) {
            throw new ConflictException('Ventilation par ligne obligatoire pour un avoir partiel taxable.');
          }
          const creditNote = await tx.creditNote.create({
            data: {
              number: await nextDocumentNumber(tx, 'AV'),
              operationKey,
              invoiceId,
              amount,
              reason: normalizedReason,
              issuedAt: new Date(),
              ...(detail
                ? {
                    netAmount: detail.netAmount,
                    taxAmount: detail.taxAmount,
                    lines: { create: inEntryOrder(detail.lines) },
                  }
                : {}),
            },
            include: { lines: { orderBy: { id: 'asc' } } },
          });
          // Publish a new order row version to serialize concurrent payments and credits.
          await tx.salesOrder.update({
            where: { id: order.id },
            data: { amountPaid: order.amountPaid },
          });
          await tx.auditLog.create({
            data: {
              actorId,
              action: 'CREDIT_NOTE_ISSUED',
              entityType: 'CreditNote',
              entityId: creditNote.id,
              ...(stores.length === 1 ? { storeId: stores[0] } : {}),
              payload: { invoiceId, storeIds: stores, amount: amount.toString(), reason: normalizedReason },
            },
          });
          return creditNote;
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      ),
    );
  }

  /** Quantités facturées, livrées et déjà rendues, ligne par ligne. */
  private async returnLines(tx: Prisma.TransactionClient, invoiceId: string, actorId: string) {
    const context = await this.context(tx, invoiceId, actorId);
    const { invoice, order } = context;
    const delivered = await tx.deliveryLine.groupBy({
      by: ['storeId', 'productId'],
      where: { delivery: { orderId: order.id, status: 'CONFIRMED' } },
      _sum: { quantity: true },
    });
    const products = await tx.product.findMany({
      where: { id: { in: invoice.lines.map((line) => line.productId) } },
      select: { id: true, name: true },
    });
    // La facture reprend les lignes de la commande, qui seules connaissent le magasin.
    const unmatched = [...order.lines];
    const deliveredLeft = new Map(
      delivered.map((item) => [
        item.storeId + ':' + item.productId,
        item._sum.quantity ?? new Prisma.Decimal(0),
      ]),
    );
    const lines = invoice.lines.flatMap((line) => {
      const index = unmatched.findIndex(
        (item) =>
          item.productId === line.productId &&
          item.quantity.eq(line.quantity) &&
          item.unitPrice.eq(line.unitPrice) &&
          item.discount.eq(line.discount),
      );
      if (index < 0 || line.productId === INSTALLATION_PRODUCT_ID) return [];
      const [{ storeId }] = unmatched.splice(index, 1);
      // Deux lignes du même article se partagent les livraisons, elles ne les comptent pas deux fois.
      const key = storeId + ':' + line.productId;
      const available = deliveredLeft.get(key) ?? new Prisma.Decimal(0);
      const share = Prisma.Decimal.min(line.quantity, available);
      deliveredLeft.set(key, available.minus(share));
      const prior = invoice.creditNotes
        .flatMap((note) => note.lines)
        .filter((item) => item.invoiceLineId === line.id);
      return [
        {
          invoiceLineId: line.id,
          productId: line.productId,
          productName: products.find((item) => item.id === line.productId)?.name ?? 'Article',
          storeId,
          quantity: line.quantity,
          net: line.lineTotal.minus(line.taxAmount),
          priorNet: prior.reduce((sum, item) => sum.plus(item.netAmount), new Prisma.Decimal(0)),
          delivered: share,
          returned: prior.reduce((sum, item) => sum.plus(item.quantity ?? 0), new Prisma.Decimal(0)),
        },
      ];
    });
    return { ...context, lines };
  }

  returnOptions(invoiceId: string, actorId: string) {
    return this.prisma.$transaction(
      async (tx) => {
        const { lines } = await this.returnLines(tx, invoiceId, actorId);
        return lines.map((line) => ({
          invoiceLineId: line.invoiceLineId,
          productName: line.productName,
          quantity: line.quantity.toFixed(0),
          delivered: line.delivered.toFixed(0),
          returned: line.returned.toFixed(0),
          returnable: line.priorNet.lt(line.net) ? returnableQuantity(line).toFixed(0) : '0',
        }));
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  /**
   * Retour d’articles livrés : avoir, remise en stock et remboursement de ce que le client a payé
   * au-delà de ce qu’il doit encore, dans une seule transaction.
   */
  async customerReturn(invoiceId: string, actorId: string, input: CustomerReturnInput) {
    const reason = input.reason.trim();
    if (reason.length < 10 || reason.length > 500)
      throw new ConflictException('Un motif détaillé est obligatoire.');
    if (new Set(input.lines.map((line) => line.invoiceLineId)).size !== input.lines.length)
      throw new ConflictException('Une ligne ne peut être rendue qu’une fois par retour.');
    return retryWriteConflict(() =>
      this.prisma.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT o.id FROM "SalesOrder" o JOIN "Invoice" i ON i."orderId" = o.id WHERE i.id = ${invoiceId}::uuid FOR UPDATE OF o`;
          const existing = await tx.creditNote.findUnique({
            where: { operationKey: input.operationKey },
            include: { lines: true, refund: true },
          });
          if (existing) {
            const same =
              existing.invoiceId === invoiceId &&
              existing.lines.length === input.lines.length &&
              input.lines.every((line) =>
                existing.lines.some(
                  (saved) => saved.invoiceLineId === line.invoiceLineId && saved.quantity?.eq(line.quantity),
                ),
              );
            if (!same) throw new ConflictException('Clé de retour déjà utilisée avec d’autres données.');
            return this.returnResult(existing, existing.refund);
          }
          const context = await this.returnLines(tx, invoiceId, actorId);
          const { invoice, order, stores } = context;
          const returned = input.lines.map((requested) => {
            const line = context.lines.find((item) => item.invoiceLineId === requested.invoiceLineId);
            if (!line) throw new ConflictException('Ligne introuvable sur cette facture.');
            const quantity = new Prisma.Decimal(requested.quantity);
            try {
              return { line, quantity, net: returnNetAmount(line, quantity) };
            } catch (error) {
              throw new ConflictException((error as Error).message);
            }
          });
          const detail = this.calculate(
            invoice,
            returned.map((item) => ({
              invoiceLineId: item.line.invoiceLineId,
              netAmount: item.net.toFixed(2),
            })),
          );
          const amount = new Prisma.Decimal(detail.netAmount).plus(detail.taxAmount);
          const credited = invoice.creditNotes.reduce(
            (sum, note) => sum.plus(note.amount),
            new Prisma.Decimal(0),
          );
          // Ce que le client a versé au-delà de ce qu’il doit après le retour lui est rendu.
          const excess = order.amountPaid.minus(order.total.minus(credited).minus(amount));
          const refundAmount = Prisma.Decimal.max(excess, 0);
          if (refundAmount.gt(0) && !input.refundMethod)
            throw new ConflictException(
              'Indiquez comment rembourser ' + francs(refundAmount) + ' au client.',
            );
          if (refundAmount.gt(0) && invoice.allocations.length)
            throw new ConflictException('Annulez les affectations de règlements avant ce retour.');
          const creditNote = await tx.creditNote.create({
            data: {
              number: await nextDocumentNumber(tx, 'AV'),
              operationKey: input.operationKey,
              invoiceId,
              amount,
              reason,
              issuedAt: new Date(),
              netAmount: detail.netAmount,
              taxAmount: detail.taxAmount,
              lines: {
                create: inEntryOrder(detail.lines).map((line) => ({
                  ...line,
                  quantity: returned.find((item) => item.line.invoiceLineId === line.invoiceLineId)!.quantity,
                })),
              },
            },
            include: { lines: true },
          });
          if (input.restock) {
            for (const item of returned) {
              const { storeId, productId } = item.line;
              await tx.storeStock.update({
                where: { storeId_productId: { storeId, productId } },
                data: { quantity: { increment: item.quantity } },
              });
              await tx.stockMovement.create({
                data: {
                  storeId,
                  productId,
                  type: 'RETURN_IN',
                  quantity: item.quantity,
                  referenceType: 'CreditNote',
                  referenceId: creditNote.id,
                  operationKey: `customer-return:${creditNote.id}:${item.line.invoiceLineId}`,
                  actorId,
                  reason: 'Retour client ' + creditNote.number,
                },
              });
            }
          }
          let refund = null;
          if (refundAmount.gt(0)) {
            const method = input.refundMethod!;
            const cashMovementId =
              method === 'CASH'
                ? await this.takeFromDrawer(
                    tx,
                    returned[0].line.storeId,
                    refundAmount,
                    actorId,
                    creditNote.number,
                  )
                : null;
            refund = await tx.customerRefund.create({
              data: {
                creditNoteId: creditNote.id,
                orderId: order.id,
                amount: refundAmount,
                method,
                cashMovementId,
                refundedById: actorId,
              },
            });
          }
          const amountPaid = order.amountPaid.minus(refundAmount);
          // Toujours réécrire la commande : cela sérialise les encaissements concurrents.
          await tx.salesOrder.update({
            where: { id: order.id },
            data: {
              amountPaid,
              paymentStatus: amountPaid.eq(0)
                ? 'UNPAID'
                : amountPaid.gte(order.total)
                  ? 'PAID'
                  : 'PARTIALLY_PAID',
            },
          });
          await tx.auditLog.create({
            data: {
              actorId,
              action: 'CUSTOMER_RETURN_RECORDED',
              entityType: 'CreditNote',
              entityId: creditNote.id,
              ...(stores.length === 1 ? { storeId: stores[0] } : {}),
              payload: {
                invoiceId,
                storeIds: stores,
                amount: amount.toFixed(2),
                refunded: refundAmount.toFixed(2),
                restocked: input.restock,
                reason,
              },
            },
          });
          return this.returnResult(creditNote, refund);
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      ),
    );
  }

  private returnResult(
    creditNote: { id: string; number: string; amount: Prisma.Decimal },
    refund: { amount: Prisma.Decimal; method: PaymentMethod } | null,
  ) {
    return {
      creditNoteId: creditNote.id,
      number: creditNote.number,
      amount: creditNote.amount.toFixed(2),
      refunded: refund?.amount.toFixed(2) ?? '0.00',
      refundMethod: refund?.method ?? null,
    };
  }

  private async takeFromDrawer(
    tx: Prisma.TransactionClient,
    storeId: string,
    amount: Prisma.Decimal,
    actorId: string,
    number: string,
  ): Promise<string> {
    const sessions = await tx.cashSession.findMany({
      where: { closedAt: null, register: { storeId } },
      select: { id: true },
      take: 2,
    });
    if (sessions.length !== 1)
      throw new ConflictException(
        'Ouvrez une seule caisse dans le magasin du retour pour rembourser en espèces.',
      );
    const { movement } = await recordDrawerMovement(tx, {
      sessionId: sessions[0].id,
      storeId,
      amount: amount.negated(),
      actorId,
      reason: 'Remboursement retour client ' + number,
    });
    await tx.auditLog.create({
      data: {
        actorId,
        storeId,
        action: 'CASH_CUSTOMER_REFUND',
        entityType: 'Treasury',
        entityId: movement.id,
        payload: { amount: amount.toFixed(2), creditNote: number },
      },
    });
    return movement.id;
  }
}
