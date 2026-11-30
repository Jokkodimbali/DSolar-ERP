import { randomUUID } from 'node:crypto';
import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import {
  accessibleActiveStoreIds,
  assertActiveStoreAccess,
} from '../../../infrastructure/prisma/store-access';
import { InvoiceUpdateInput, InvoicesRepository } from '../application/invoices.port';
import { assertStoredSalesPricing, salesPricing } from './sales-pricing';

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
          include: { lines: true },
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
        return tx.invoice.findFirst({
          where: { id, order: this.visibleOrder(storeIds) },
          include: { lines: true },
        });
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
          include: { lines: true, invoices: true },
        });
        if (!order) throw new NotFoundException('Commande introuvable.');
        const stores = [...new Set(order.lines.map((line) => line.storeId))];
        await assertActiveStoreAccess(tx, actorId, stores, 'Accès insuffisant aux magasins de la commande.');
        if (!['CONFIRMED', 'PARTIALLY_DELIVERED', 'DELIVERED'].includes(order.status)) {
          throw new ConflictException('Seule une commande confirmée peut être facturée.');
        }
        if (order.invoices.length) throw new ConflictException('Commande déjà facturée.');
        const pricing = assertStoredSalesPricing(order.lines, order.total);
        const lines = order.lines.map((line, index) => ({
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
            number: `FAC-${randomUUID().slice(0, 12).toUpperCase()}`,
            customerId: order.customerId,
            orderId,
            totalHt,
            totalTax,
            totalTtc,
            lines: {
              create: lines,
            },
          },
          include: { lines: true },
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

  async update(id: string, input: InvoiceUpdateInput, actorId: string) {
    return this.prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Invoice" WHERE id = ${id}::uuid FOR UPDATE`;
        const invoice = await tx.invoice.findUnique({
          where: { id },
          include: {
            lines: true,
            allocations: true,
            creditNotes: true,
            order: { include: { lines: true } },
          },
        });
        if (!invoice) throw new NotFoundException('Facture introuvable.');
        if (!invoice.order) throw new ConflictException('Commande associée introuvable.');
        const stores = [...new Set(invoice.order.lines.map((line) => line.storeId))];
        await assertActiveStoreAccess(tx, actorId, stores, 'Accès insuffisant aux magasins.');
        if (invoice.status !== 'DRAFT')
          throw new ConflictException('Seul un brouillon de facture peut être modifié.');
        if (invoice.allocations.length || invoice.creditNotes.length)
          throw new ConflictException(
            'Une facture liée à un règlement ou un avoir ne peut pas être modifiée.',
          );
        if (
          !input.lines.length ||
          input.lines.length !== invoice.lines.length ||
          new Set(input.lines.map((line) => line.id)).size !== input.lines.length ||
          input.lines.some((line) => !invoice.lines.some((saved) => saved.id === line.id))
        )
          throw new ConflictException('Les lignes de la facture ne correspondent pas au brouillon.');

        const orderKeys = invoice.order.lines
          .map((line) => `${line.productId}:${line.quantity.toFixed(3)}`)
          .sort();
        const invoiceKeys = invoice.lines
          .map((line) => `${line.productId}:${line.quantity.toFixed(3)}`)
          .sort();
        if (
          orderKeys.length !== invoiceKeys.length ||
          orderKeys.some((key, index) => key !== invoiceKeys[index])
        )
          throw new ConflictException('Les lignes du brouillon ne correspondent plus à la commande.');

        const edits = new Map(input.lines.map((line) => [line.id, line]));
        const drafts = invoice.lines.map((line) => {
          const edit = edits.get(line.id)!;
          const unitPrice = new Prisma.Decimal(edit.unitPrice);
          const discount = new Prisma.Decimal(edit.discount);
          const taxRate = new Prisma.Decimal(edit.taxRate);
          if (
            !unitPrice.isFinite() ||
            unitPrice.isNegative() ||
            unitPrice.decimalPlaces() > 2 ||
            !discount.isFinite() ||
            discount.isNegative() ||
            discount.decimalPlaces() > 2 ||
            !taxRate.isFinite() ||
            taxRate.isNegative() ||
            taxRate.greaterThan(100) ||
            taxRate.decimalPlaces() > 4
          )
            throw new ConflictException('Prix, remise ou taux de taxe invalide.');
          return { ...line, unitPrice, discount, taxRate };
        });
        const totals = salesPricing(drafts);
        for (let index = 0; index < drafts.length; index += 1) {
          const line = drafts[index];
          const calculated = totals.lines[index];
          await tx.invoiceLine.update({
            where: { id: line.id },
            data: {
              unitPrice: line.unitPrice,
              discount: line.discount,
              taxRate: line.taxRate,
              taxAmount: new Prisma.Decimal(calculated.tax),
              lineTotal: new Prisma.Decimal(calculated.total),
            },
          });
        }
        const updated = await tx.invoice.update({
          where: { id },
          data: {
            totalHt: new Prisma.Decimal(totals.totalHt),
            totalTax: new Prisma.Decimal(totals.totalTax),
            totalTtc: new Prisma.Decimal(totals.totalTtc),
          },
          include: { lines: true },
        });
        await tx.auditLog.create({
          data: {
            actorId,
            action: 'INVOICE_UPDATED',
            entityType: 'Invoice',
            entityId: id,
            ...(stores.length === 1 ? { storeId: stores[0] } : {}),
            payload: { orderId: invoice.orderId, storeIds: stores, editedLines: drafts.length },
          },
        });
        return updated;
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
          include: { order: { include: { lines: true } } },
        });
        if (!invoice) throw new NotFoundException('Facture introuvable.');
        if (!invoice.order) throw new ForbiddenException('Accès insuffisant aux magasins.');
        const stores = [...new Set(invoice.order.lines.map((line) => line.storeId))];
        await assertActiveStoreAccess(tx, actorId, stores, 'Accès insuffisant aux magasins.');
        if (invoice.status !== 'DRAFT') throw new ConflictException('Facture déjà traitée.');
        if (!['CONFIRMED', 'PARTIALLY_DELIVERED', 'DELIVERED'].includes(invoice.order.status))
          throw new ConflictException(
            'La commande doit être confirmée et non annulée pour émettre la facture.',
          );
        const updated = await tx.invoice.update({
          where: { id },
          data: { status: 'ISSUED', issuedAt: new Date() },
          include: { lines: true },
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
          include: { order: { include: { lines: true } }, allocations: true, creditNotes: true },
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
          include: { lines: true },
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
