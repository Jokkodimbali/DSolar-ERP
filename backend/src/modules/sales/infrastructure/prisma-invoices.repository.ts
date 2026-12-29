import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import {
  accessibleActiveStoreIds,
  assertActiveStoreAccess,
} from '../../../infrastructure/prisma/store-access';
import { InvoicesRepository } from '../application/invoices.port';
import { invoiceCreatorNames } from './invoice-creators';

import { createInvoiceWithin, issueInvoiceWithin } from './order-invoicing';
import { retryWriteConflict } from '../../../infrastructure/prisma/retry-write-conflict';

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

  createFromOrder(orderId: string, actorId: string) {
    return retryWriteConflict(() =>
      this.prisma.$transaction((tx) => createInvoiceWithin(tx, orderId, actorId), {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      }),
    );
  }

  issue(id: string, actorId: string) {
    return retryWriteConflict(() =>
      this.prisma.$transaction((tx) => issueInvoiceWithin(tx, id, actorId), {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      }),
    );
  }

  async cancel(id: string, actorId: string) {
    return retryWriteConflict(() =>
      this.prisma.$transaction(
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
      ),
    );
  }
}
