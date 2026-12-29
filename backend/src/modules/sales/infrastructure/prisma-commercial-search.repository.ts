import { Injectable } from '@nestjs/common';
import { DocumentStatus, InvoiceStatus, OrderStatus, Prisma, ReceiptStatus } from '@prisma/client';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { pageBounds, pageResult } from '../../../shared/pagination';
import {
  CommercialCriteria,
  CommercialKind,
  CommercialSearchPort,
} from '../application/commercial-search.port';
import { ALL_STORE_ROLES } from '../../identity/domain/internal-permissions';
import { invoiceCreatorNames } from './invoice-creators';
import { commercialScope } from './commercial-scope';

@Injectable()
export class PrismaCommercialSearchRepository implements CommercialSearchPort {
  constructor(private readonly prisma: PrismaService) {}

  async search(kind: CommercialKind, actorId: string, query: CommercialCriteria) {
    const { page, limit, skip } = pageBounds(query);
    const search = query.search?.trim();
    const contains = search ? { contains: search, mode: 'insensitive' as const } : undefined;
    const db = this.prisma;
    const scope = await commercialScope(db, actorId);
    if (kind === 'customers') {
      const where: Prisma.CustomerWhereInput = {
        // Le filtre s’ajoute au portefeuille autorisé ; il ne le remplace jamais.
        AND: [
          scope,
          query.status === 'UNASSIGNED' ? { commercialId: null } : {},
          query.commercialId ? { commercialId: query.commercialId } : {},
        ],
        ...(contains
          ? { OR: [{ name: contains }, { taxId: contains }, { email: contains }, { phone: contains }] }
          : {}),
      };
      const [items, total] = await Promise.all([
        db.customer.findMany({
          where,
          orderBy: [{ name: 'asc' }, { id: 'asc' }],
          skip,
          take: limit,
          include: { commercial: { select: { id: true, fullName: true } } },
        }),
        db.customer.count({ where }),
      ]);
      return pageResult(items, total, page, limit);
    }
    const seesAllStores = await db.user.findFirst({
      where: {
        id: actorId,
        status: 'ACTIVE',
        roles: { some: { role: { code: { in: [...ALL_STORE_ROLES] } } } },
      },
      select: { id: true },
    });
    const visibleStore: Prisma.StoreWhereInput = {
      status: 'ACTIVE',
      ...(seesAllStores ? {} : { userAccess: { some: { userId: actorId, user: { status: 'ACTIVE' } } } }),
    };
    const visible = {
      lines: {
        some: { ...(query.storeId ? { storeId: query.storeId } : {}), store: visibleStore },
        every: { store: visibleStore },
      },
    };
    const common = {
      customerId: query.customerId,
      ...(contains ? { OR: [{ number: contains }, { customer: { name: contains } }] } : {}),
    };
    if (kind === 'proformas') {
      const visibleStoreIds = seesAllStores
        ? (await db.store.findMany({ where: { status: 'ACTIVE' }, select: { id: true } })).map(
            (store) => store.id,
          )
        : (
            await db.userStoreAccess.findMany({
              where: { userId: actorId, user: { status: 'ACTIVE' }, store: { status: 'ACTIVE' } },
              select: { storeId: true },
            })
          ).map((access) => access.storeId);
      const now = new Date();
      const expiry: Prisma.ProformaWhereInput = { status: 'ISSUED', expiresAt: { lte: now } };
      const status: Prisma.ProformaWhereInput =
        query.status === 'EXPIRED'
          ? { OR: [{ status: 'EXPIRED' }, expiry] }
          : query.status === 'ISSUED'
            ? { status: 'ISSUED', OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] }
            : { status: query.status as DocumentStatus | undefined };
      const where: Prisma.ProformaWhereInput = {
        AND: [
          scope,
          common,
          status,
          {
            lines: {
              some: query.storeId ? { storeId: query.storeId } : {},
              every: { storeId: { in: visibleStoreIds } },
            },
          },
        ],
      };
      const [items, total] = await Promise.all([
        db.proforma.findMany({
          where,
          include: {
            lines: { orderBy: { id: 'asc' } },
            customer: { select: { name: true, phone: true } },
            salesOrders: { select: { paymentStatus: true } },
          },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          skip,
          take: limit,
        }),
        db.proforma.count({ where }),
      ]);
      return pageResult(
        items.map(({ customer, ...item }) => ({
          ...item,
          customerName: customer.name,
          customerPhone: customer.phone,
          status:
            item.status === 'ISSUED' && item.expiresAt && item.expiresAt <= now ? 'EXPIRED' : item.status,
        })),
        total,
        page,
        limit,
      );
    }
    if (kind === 'orders') {
      const where: Prisma.SalesOrderWhereInput = {
        ...scope,
        ...common,
        ...visible,
        status: query.status as OrderStatus | undefined,
        proformaId: query.proformaId,
      };
      const [items, total] = await Promise.all([
        db.salesOrder.findMany({
          where,
          include: { lines: { orderBy: { id: 'asc' } }, customer: { select: { name: true } } },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          skip,
          take: limit,
        }),
        db.salesOrder.count({ where }),
      ]);
      return pageResult(items, total, page, limit);
    }
    if (kind === 'deliveries') {
      const where: Prisma.DeliveryNoteWhereInput = {
        orderId: query.orderId,
        order: { ...scope, ...visible, customerId: query.customerId },
        status: query.status as ReceiptStatus | undefined,
        ...(contains
          ? {
              OR: [
                { number: contains },
                { order: { number: contains } },
                { order: { customer: { name: contains } } },
              ],
            }
          : {}),
      };
      const [items, total] = await Promise.all([
        db.deliveryNote.findMany({
          where,
          include: { lines: { orderBy: { id: 'asc' } } },
          orderBy: [{ number: 'desc' }, { id: 'desc' }],
          skip,
          take: limit,
        }),
        db.deliveryNote.count({ where }),
      ]);
      return pageResult(items, total, page, limit);
    }
    if (kind === 'payments') {
      const orderScope = seesAllStores
        ? {
            lines: {
              some: query.storeId ? { storeId: query.storeId } : {},
              every: { store: { status: 'ACTIVE' as const } },
            },
          }
        : visible;
      const where: Prisma.PaymentWhereInput = {
        orderId: query.orderId,
        order: { ...scope, ...orderScope, customerId: query.customerId },
        ...(query.status ? { reversals: query.status === 'ACTIVE' ? { none: {} } : { some: {} } } : {}),
        ...(contains
          ? {
              OR: [
                { externalReference: contains },
                { order: { number: contains } },
                { order: { customer: { name: contains } } },
              ],
            }
          : {}),
      };
      const [items, total] = await Promise.all([
        db.payment.findMany({
          where,
          select: {
            id: true,
            orderId: true,
            amount: true,
            method: true,
            installmentNumber: true,
            receivedAt: true,
            reversals: { select: { amount: true, createdAt: true } },
          },
          orderBy: [{ receivedAt: 'desc' }, { id: 'desc' }],
          skip,
          take: limit,
        }),
        db.payment.count({ where }),
      ]);
      return pageResult(
        items.map((item) => ({ ...item, status: item.reversals.length ? 'REVERSED' : 'ACTIVE' })),
        total,
        page,
        limit,
      );
    }
    if (kind === 'credit-notes') {
      const where: Prisma.CreditNoteWhereInput = {
        invoiceId: query.invoiceId,
        invoice: { ...scope, customerId: query.customerId, order: visible },
        ...(contains
          ? { OR: [{ number: contains }, { reason: contains }, { invoice: { number: contains } }] }
          : {}),
      };
      const [items, total] = await Promise.all([
        db.creditNote.findMany({
          where,
          include: { lines: { orderBy: { id: 'asc' } } },
          orderBy: [{ issuedAt: 'desc' }, { id: 'desc' }],
          skip,
          take: limit,
        }),
        db.creditNote.count({ where }),
      ]);
      return pageResult(items, total, page, limit);
    }
    const where: Prisma.InvoiceWhereInput = {
      ...scope,
      ...common,
      order: visible,
      orderId: query.orderId,
      status: query.status as InvoiceStatus | undefined,
    };
    const [items, total] = await Promise.all([
      db.invoice.findMany({
        where,
        include: { lines: { orderBy: { id: 'asc' } } },
        orderBy: [{ number: 'desc' }, { id: 'desc' }],
        skip,
        take: limit,
      }),
      db.invoice.count({ where }),
    ]);
    const creators = await invoiceCreatorNames(
      db,
      items.map((item) => item.id),
    );
    const named = items.map((item) => ({ ...item, createdByName: creators.get(item.id) ?? null }));
    return pageResult(named, total, page, limit);
  }
}
