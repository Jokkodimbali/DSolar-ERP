import { randomUUID } from 'node:crypto';
import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import {
  accessibleActiveStoreIds,
  assertActiveStoreAccess,
} from '../../../infrastructure/prisma/store-access';
import { InvoicesRepository } from '../application/invoices.port';
import { nextDocumentNumber } from './document-numbering';
import { invoiceCreatorNames } from './invoice-creators';
import { assertStoredSalesPricing } from './sales-pricing';

type PricedLine = {
  productId: string;
  quantity: Prisma.Decimal;
  unitPrice: Prisma.Decimal;
  discount: Prisma.Decimal;
  taxRate: Prisma.Decimal;
  lineTotal: Prisma.Decimal;
};

function lineSignature(line: PricedLine): string {
  return [
    line.productId,
    line.quantity.toFixed(3),
    line.unitPrice.toFixed(2),
    line.discount.toFixed(2),
    line.taxRate.toFixed(4),
    line.lineTotal.toFixed(2),
  ].join(':');
}

/**
 * Une facture reprend exactement les lignes et les montants de sa commande : c'est la commande
 * qui fixe ce que le client doit, et les paiements sont suivis sur la commande.
 */
export function assertInvoiceMatchesOrder(
  invoice: {
    totalHt: Prisma.Decimal;
    totalTax: Prisma.Decimal;
    totalTtc: Prisma.Decimal;
    lines: PricedLine[];
  },
  order: { total: Prisma.Decimal; lines: PricedLine[] },
): void {
  const pricing = assertStoredSalesPricing(order.lines, order.total);
  const orderLines = order.lines.map(lineSignature).sort();
  const invoiceLines = invoice.lines.map(lineSignature).sort();
  if (
    !invoice.totalHt.eq(pricing.totalHt) ||
    !invoice.totalTax.eq(pricing.totalTax) ||
    !invoice.totalTtc.eq(order.total) ||
    orderLines.length !== invoiceLines.length ||
    orderLines.some((line, index) => line !== invoiceLines[index])
  )
    throw new ConflictException(
      'Cette facture ne correspond plus à sa commande. Annulez ce brouillon puis créez une nouvelle facture.',
    );
}

import { inEntryOrder } from '../domain/line-order';
@Injectable()
export class PrismaInvoicesRepository implements InvoicesRepository {
  constructor(private readonly prisma: PrismaService) {}

  private readonly visibleOrder = (storeIds: string[]): Prisma.SalesOrderWhereInput => ({
    lines: {
      some: {},
      every: { storeId: { in: storeIds } },
    },
  });

  list(actorId: string) {
    return this.prisma.$transaction(
      async (tx) => {
        const storeIds = await accessibleActiveStoreIds(tx, actorId);
        if (!storeIds.length) return [];
        return tx.invoice.findMany({
          where: { order: this.visibleOrder(storeIds) },
          include: { lines: { orderBy: { id: 'asc' } } },
          orderBy: { number: 'desc' },
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  find(id: string, actorId: string) {
    return this.prisma.$transaction(
      async (tx) => {
        const storeIds = await accessibleActiveStoreIds(tx, actorId);
        if (!storeIds.length) return null;
        const invoice = await tx.invoice.findFirst({
          where: { id, order: this.visibleOrder(storeIds) },
          include: { lines: { orderBy: { id: 'asc' } } },
        });
        if (!invoice) return null;
        const createdByName = (await invoiceCreatorNames(tx, [id])).get(id) ?? null;
        return { ...invoice, createdByName };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  async createFromOrder(orderId: string, actorId: string) {
    return this.prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM "SalesOrder" WHERE id = ${orderId}::uuid FOR UPDATE`;
        const order = await tx.salesOrder.findUnique({
          where: { id: orderId },
          include: {
            lines: { orderBy: { id: 'asc' } },
            invoices: { where: { status: { not: 'CANCELLED' } } },
          },
        });
        if (!order) throw new NotFoundException('Commande introuvable.');
        const stores = [...new Set(order.lines.map((line) => line.storeId))];
        await assertActiveStoreAccess(tx, actorId, stores, 'Accès insuffisant aux magasins de la commande.');
        if (!['CONFIRMED', 'PARTIALLY_DELIVERED', 'DELIVERED'].includes(order.status)) {
          throw new ConflictException('Seule une commande confirmée peut être facturée.');
        }
        if (order.invoices.length) throw new ConflictException('Commande déjà facturée.');
        const pricing = assertStoredSalesPricing(order.lines, order.total);
        const lines = inEntryOrder(order.lines).map((line, index) => ({
          id: line.id,
          productId: line.productId,
          quantity: line.quantity,
          unitPrice: line.unitPrice,
          discount: line.discount,
          taxRate: line.taxRate,
          taxAmount: new Prisma.Decimal(pricing.lines[index].tax),
          lineTotal: new Prisma.Decimal(pricing.lines[index].total),
        }));
        const totalHt = new Prisma.Decimal(pricing.totalHt);
        const totalTax = new Prisma.Decimal(pricing.totalTax);
        const totalTtc = new Prisma.Decimal(pricing.totalTtc);
        const invoice = await tx.invoice.create({
          data: {
            // Le numéro définitif n’est attribué qu’à l’émission : un brouillon annulé ne laisse aucun trou.
            number: `BROUILLON-${randomUUID().slice(0, 12).toUpperCase()}`,
            customerId: order.customerId,
            orderId,
            totalHt,
            totalTax,
            totalTtc,
            lines: {
              create: lines,
            },
          },
          include: { lines: { orderBy: { id: 'asc' } } },
        });
        await tx.auditLog.create({
          data: {
            actorId,
            action: 'INVOICE_CREATED',
            entityType: 'Invoice',
            entityId: invoice.id,
            ...(stores.length === 1 ? { storeId: stores[0] } : {}),
            payload: { orderId, storeIds: stores },
          },
        });
        return invoice;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  async issue(id: string, actorId: string) {
    return this.prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Invoice" WHERE id = ${id}::uuid FOR UPDATE`;
        const invoice = await tx.invoice.findUnique({
          where: { id },
          include: {
            lines: { orderBy: { id: 'asc' } },
            order: { include: { lines: { orderBy: { id: 'asc' } } } },
          },
        });
        if (!invoice) throw new NotFoundException('Facture introuvable.');
        if (!invoice.order) throw new ForbiddenException('Accès insuffisant aux magasins.');
        const stores = [...new Set(invoice.order.lines.map((line) => line.storeId))];
        await assertActiveStoreAccess(tx, actorId, stores, 'Accès insuffisant aux magasins.');
        if (invoice.status !== 'DRAFT') throw new ConflictException('Facture déjà traitée.');
        assertInvoiceMatchesOrder(invoice, invoice.order);
        if (!['CONFIRMED', 'PARTIALLY_DELIVERED', 'DELIVERED'].includes(invoice.order.status))
          throw new ConflictException(
            'La commande doit être confirmée et non annulée pour émettre la facture.',
          );
        const updated = await tx.invoice.update({
          where: { id },
          data: { status: 'ISSUED', issuedAt: new Date(), number: await nextDocumentNumber(tx, 'FAC') },
          include: { lines: { orderBy: { id: 'asc' } } },
        });
        await tx.auditLog.create({
          data: {
            actorId,
            action: 'INVOICE_ISSUED',
            entityType: 'Invoice',
            entityId: id,
            ...(stores.length === 1 ? { storeId: stores[0] } : {}),
            payload: { orderId: invoice.orderId, storeIds: stores },
          },
        });
        return updated;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  async cancel(id: string, actorId: string) {
    return this.prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Invoice" WHERE id = ${id}::uuid FOR UPDATE`;
        const invoice = await tx.invoice.findUnique({
          where: { id },
          include: {
            order: { include: { lines: { orderBy: { id: 'asc' } } } },
            allocations: true,
            creditNotes: true,
          },
        });
        if (!invoice) throw new NotFoundException('Facture introuvable.');
        if (!invoice.order) throw new ForbiddenException('Accès insuffisant aux magasins.');
        const stores = [...new Set(invoice.order.lines.map((line) => line.storeId))];
        await assertActiveStoreAccess(tx, actorId, stores, 'Accès insuffisant aux magasins.');
        if (invoice.status !== 'DRAFT') {
          throw new ConflictException('Une facture émise doit être corrigée par un avoir.');
        }
        if (invoice.allocations.length || invoice.creditNotes.length) {
          throw new ConflictException('Facture déjà liée à des paiements ou avoirs.');
        }
        const updated = await tx.invoice.update({
          where: { id },
          data: { status: 'CANCELLED' },
          include: { lines: { orderBy: { id: 'asc' } } },
        });
        await tx.auditLog.create({
          data: {
            actorId,
            action: 'INVOICE_CANCELLED',
            entityType: 'Invoice',
            entityId: id,
            ...(stores.length === 1 ? { storeId: stores[0] } : {}),
            payload: { orderId: invoice.orderId, storeIds: stores },
          },
        });
        return updated;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }
}
