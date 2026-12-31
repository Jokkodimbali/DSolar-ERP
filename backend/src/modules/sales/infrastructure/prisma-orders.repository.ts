import { randomUUID } from 'node:crypto';
import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DocumentStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import {
  accessibleActiveStoreIds,
  assertActiveStoreAccess,
} from '../../../infrastructure/prisma/store-access';
import { OrdersRepository, ValidationPayment } from '../application/orders.port';
import { assertStoredSalesPricing } from './sales-pricing';
import { inEntryOrder } from '../domain/line-order';
import { goodsLines } from '../domain/installation';
import { PrismaProformasRepository } from './prisma-proformas.repository';
import { PrismaPaymentsRepository } from './prisma-payments.repository';
import { assertProformaAsSeen, assertValidatedBySameSeller } from './proforma-teamwork';
import { SALES_TRANSACTION } from './sales-transaction';
import { retryWriteConflict } from '../../../infrastructure/prisma/retry-write-conflict';
import { assertCommercialOwner, commercialScope } from './commercial-scope';
import { calendarDay } from '../application/calendar-day';

@Injectable()
export class PrismaOrdersRepository implements OrdersRepository {
  private readonly proformas: PrismaProformasRepository;
  private readonly payments: PrismaPaymentsRepository;

  constructor(private readonly prisma: PrismaService) {
    this.proformas = new PrismaProformasRepository(prisma);
    this.payments = new PrismaPaymentsRepository(prisma);
  }

  // prettier-ignore
  list(actorId: string) {
    return this.prisma.$transaction(async (tx) => {
      const storeIds = await accessibleActiveStoreIds(tx, actorId);
      const scope = await commercialScope(tx, actorId);
      if (!storeIds.length) return [];
      return tx.salesOrder.findMany({
        where: { ...scope, lines: { some: {}, every: { storeId: { in: storeIds } } } },
        include: { lines: { orderBy: { id: 'asc' }, include: { product: { select: { name: true, sku: true } }, store: { select: { name: true } } } }, customer: { select: { name: true } } },
        orderBy: { createdAt: 'desc' },
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }

  // prettier-ignore
  find(id: string, actorId: string) {
    return this.prisma.$transaction(async (tx) => {
      const storeIds = await accessibleActiveStoreIds(tx, actorId);
      const scope = await commercialScope(tx, actorId);
      if (!storeIds.length) return null;
      return tx.salesOrder.findFirst({
        where: { id, ...scope, lines: { some: {}, every: { storeId: { in: storeIds } } } },
        include: {
          customer: { select: { name: true } },
          lines: { orderBy: { id: 'asc' }, include: { product: { select: { name: true, sku: true } }, store: { select: { name: true } } } },
        },
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }

  // prettier-ignore
  async confirm(id: string, actorId: string) {
    return retryWriteConflict(() => this.prisma.$transaction((tx) => this.confirmWithin(tx, id, actorId), SALES_TRANSACTION));
  }

  private async confirmWithin(tx: Prisma.TransactionClient, id: string, actorId: string) {
    await tx.$queryRaw`SELECT id FROM "SalesOrder" WHERE id = ${id}::uuid FOR UPDATE`;
    const order = await tx.salesOrder.findUnique({
      where: { id },
      include: { lines: { orderBy: { id: 'asc' } } },
    });
    if (!order) throw new NotFoundException('Commande introuvable.');
    await assertCommercialOwner(tx, actorId, order.commercialId);
    const storeIds = [...new Set(order.lines.map((line) => line.storeId))];
    await assertActiveStoreAccess(tx, actorId, storeIds, 'Accès insuffisant aux magasins de la commande.');

    if (order.status !== 'DRAFT')
      throw new ConflictException('Seule une commande brouillon peut être confirmée.');
    const totals = new Map<string, { storeId: string; productId: string; quantity: Prisma.Decimal }>();
    for (const line of goodsLines(order.lines)) {
      if (!line.quantity.isFinite() || !line.quantity.greaterThan(0))
        throw new ConflictException('Quantité de commande invalide.');
      const key = `${line.storeId}:${line.productId}`;
      const current = totals.get(key);
      if (current) current.quantity = current.quantity.plus(line.quantity);
      else {
        totals.set(key, {
          storeId: line.storeId,
          productId: line.productId,
          quantity: line.quantity,
        });
      }
    }
    assertStoredSalesPricing(order.lines, order.total);
    const sortedTotals = [...totals.values()].sort((a, b) => {
      const left = `${a.storeId}:${a.productId}`;
      const right = `${b.storeId}:${b.productId}`;
      return left.localeCompare(right);
    });
    for (const item of sortedTotals) {
      if (!item.quantity.greaterThan(0)) throw new ConflictException('Quantité de commande invalide.');
      const changed = await tx.$executeRaw`
            UPDATE "StoreStock"
            SET "reserved" = "reserved" + ${item.quantity}
            WHERE "storeId" = ${item.storeId}::uuid
              AND "productId" = ${item.productId}::uuid
              AND "quantity" - "reserved" >= ${item.quantity}
          `;
      if (changed !== 1)
        throw new ConflictException('Stock disponible insuffisant pour confirmer la commande.');
    }
    const updated = await tx.salesOrder.update({
      where: { id },
      data: { status: 'CONFIRMED' },
      include: { lines: { orderBy: { id: 'asc' } } },
    });
    await tx.auditLog.create({
      data: {
        actorId,
        action: 'SALES_ORDER_CONFIRMED',
        entityType: 'SalesOrder',
        entityId: id,
        ...(storeIds.length === 1 ? { storeId: storeIds[0] } : {}),
        payload: {
          storeIds,
          reservedLines: totals.size,
          number: order.number,
          commercialId: order.commercialId,
        },
      },
    });
    return updated;
  }

  // prettier-ignore
  async cancel(id: string, actorId: string) {
    return retryWriteConflict(() => this.prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM "SalesOrder" WHERE id = ${id}::uuid FOR UPDATE`;
        const order = await tx.salesOrder.findUnique({
          where: { id },
          include: { lines: { orderBy: { id: 'asc' } }, deliveries: true, payments: true, invoices: true },
        });
        if (!order) throw new NotFoundException('Commande introuvable.');
        await assertCommercialOwner(tx, actorId, order.commercialId);
        const storeIds = [...new Set(order.lines.map((line) => line.storeId))];
        await assertActiveStoreAccess(tx, actorId, storeIds, 'Accès insuffisant aux magasins de la commande.');
        if (order.status !== 'DRAFT' && order.status !== 'CONFIRMED') {
          throw new ConflictException('Cette commande ne peut plus être annulée.');
        }
        if (order.invoices?.some((invoice) => invoice.status !== 'CANCELLED')) {
          throw new ConflictException('Annulez la facture brouillon avant la commande. Une facture émise interdit cette annulation.');
        }
        if (order.deliveries.length || order.payments.length) {
          throw new ConflictException('Annulation interdite après livraison ou paiement.');
        }
        if (order.status === 'CONFIRMED') {
          const releases = new Map<string, Prisma.Decimal>();
          for (const line of goodsLines(order.lines)) {
            if (!line.quantity.isFinite() || !line.quantity.greaterThan(0))
              throw new ConflictException('Quantité de commande invalide.');
            const key = `${line.storeId}:${line.productId}`;
            releases.set(key, (releases.get(key) ?? new Prisma.Decimal(0)).plus(line.quantity));
          }
          for (const [key, quantity] of [...releases].sort(([a], [b]) => a.localeCompare(b))) {
            const [storeId, productId] = key.split(':');
            const changed = await tx.storeStock.updateMany({
              where: {
                storeId,
                productId,
                reserved: { gte: quantity },
              },
              data: { reserved: { decrement: quantity } },
            });
            if (changed.count !== 1) {
              throw new ConflictException('Réservation de stock incohérente.');
            }
          }
        }
        const updated = await tx.salesOrder.update({
          where: { id },
          data: { status: 'CANCELLED' },
          include: { lines: { orderBy: { id: 'asc' } } },
        });
        await tx.auditLog.create({
          data: {
            actorId,
            action: 'SALES_ORDER_CANCELLED',
            entityType: 'SalesOrder',
            entityId: id,
            ...(storeIds.length === 1 ? { storeId: storeIds[0] } : {}),
            payload: { storeIds, previousStatus: order.status },
          },
        });
        return updated;
      },
      SALES_TRANSACTION,
    ));
  }

  // prettier-ignore
  async convert(proformaId: string, actorId: string) {
    try {
      return await retryWriteConflict(() => this.prisma.$transaction((tx) => this.convertWithin(tx, proformaId, actorId), SALES_TRANSACTION));
    } catch (error: unknown) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')
        throw new ConflictException('Devis déjà converti ou numéro de commande déjà utilisé.');
      throw error;
    }
  }

  /**
   * Accepte le devis, crée sa commande et réserve le stock en une seule transaction :
   * si le stock manque, rien n’est modifié. Peut être relancé sans doublon.
   */
  async validate(proformaId: string, actorId: string, payment?: ValidationPayment, seenLineIds?: string[]) {
    try {
      return await retryWriteConflict(() =>
        this.prisma.$transaction(async (tx) => {
          await this.proformas.approveWithin(tx, proformaId, actorId, true);
          await assertProformaAsSeen(tx, proformaId, seenLineIds);
          const existing = await tx.salesOrder.findFirst({
            where: { proformaId },
            include: { lines: { orderBy: { id: 'asc' } } },
          });
          const order = existing ?? (await this.convertWithin(tx, proformaId, actorId));
          await assertCommercialOwner(tx, actorId, order.commercialId);
          if (order.status === 'CANCELLED')
            throw new ConflictException('La commande de ce devis a été annulée.');
          if (order.status === 'DRAFT') {
            const confirmed = await this.confirmWithin(tx, order.id, actorId);
            if (!payment) return confirmed;
            await this.collectWithin(tx, confirmed, actorId, payment);
            return tx.salesOrder.findUniqueOrThrow({
              where: { id: order.id },
              include: { lines: { orderBy: { id: 'asc' } } },
            });
          }
          const storeIds = [...new Set(order.lines.map((line) => line.storeId))];
          await assertActiveStoreAccess(
            tx,
            actorId,
            storeIds,
            'Accès insuffisant aux magasins de la commande.',
          );
          if (payment) await assertValidatedBySameSeller(tx, order.id, actorId);
          return order;
        }, SALES_TRANSACTION),
      );
    } catch (error: unknown) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')
        throw new ConflictException('Devis déjà converti ou numéro de commande déjà utilisé.');
      throw error;
    }
  }

  private async collectWithin(
    tx: Prisma.TransactionClient,
    order: { id: string; total: Prisma.Decimal },
    actorId: string,
    payment: ValidationPayment,
  ): Promise<void> {
    const amount = payment.mode === 'FULL' ? order.total : new Prisma.Decimal(payment.amount ?? 0);
    if (payment.mode === 'PARTIAL' && !(amount.greaterThan(0) && amount.lessThan(order.total)))
      throw new ConflictException('La première tranche doit être inférieure au total.');
    if (payment.mode === 'PARTIAL' && payment.balanceDueAt)
      await tx.salesOrder.update({
        where: { id: order.id },
        data: { paymentDueAt: calendarDay(payment.balanceDueAt, 'evening') },
      });
    await this.payments.recordWithin(tx, order.id, actorId, {
      amount: amount.toFixed(2),
      method: payment.method,
      idempotencyKey: `validation-${order.id}`,
    });
  }

  private async convertWithin(tx: Prisma.TransactionClient, proformaId: string, actorId: string) {
    await tx.$queryRaw`SELECT id FROM "Proforma" WHERE id = ${proformaId}::uuid FOR UPDATE`;
    const proforma = await tx.proforma.findUnique({
      where: { id: proformaId },
      include: { lines: { orderBy: { id: 'asc' } } },
    });
    if (!proforma) throw new NotFoundException('Devis proforma introuvable.');
    await assertCommercialOwner(tx, actorId, proforma.commercialId);
    const storeIds = [...new Set(proforma.lines.map((line) => line.storeId))];
    await assertActiveStoreAccess(tx, actorId, storeIds, 'Accès insuffisant aux magasins du devis.');
    if (proforma.status !== DocumentStatus.ACCEPTED)
      throw new ConflictException('Seul un devis accepté peut être converti.');
    const existing = await tx.salesOrder.findFirst({ where: { proformaId } });
    if (existing) throw new ConflictException('Ce devis a déjà été converti.');
    assertStoredSalesPricing(proforma.lines, proforma.total);
    const order = await tx.salesOrder.create({
      data: {
        number: `CMD-${randomUUID().slice(0, 12).toUpperCase()}`,
        customerId: proforma.customerId,
        deliveryAddress: proforma.deliveryAddress,
        commercialId: proforma.commercialId,
        proformaId,
        total: proforma.total,
        lines: {
          create: inEntryOrder(proforma.lines).map((line) => ({
            id: line.id,
            productId: line.productId,
            storeId: line.storeId,
            quantity: line.quantity,
            unitPrice: line.unitPrice,
            discount: line.discount,
            taxRate: line.taxRate,
            lineTotal: line.lineTotal,
          })),
        },
      },
      include: { lines: { orderBy: { id: 'asc' } } },
    });
    await tx.auditLog.create({
      data: {
        actorId,
        action: 'SALES_ORDER_CREATED',
        entityType: 'SalesOrder',
        entityId: order.id,
        ...(storeIds.length === 1 ? { storeId: storeIds[0] } : {}),
        payload: { storeIds, proformaId, number: order.number },
      },
    });
    return order;
  }
}
