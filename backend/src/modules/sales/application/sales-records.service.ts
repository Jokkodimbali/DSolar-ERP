import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { accessibleActiveStoreIds } from '../../../infrastructure/prisma/store-access';
import { SalesDocumentsService } from './sales-documents.service';
import { commercialScope } from '../infrastructure/commercial-scope';

type ArchiveKind = 'PROFORMA' | 'INVOICE';

function dakarDate(date: Date): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Dakar',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

/** TVA d'une ligne : enregistrée sur la facture, déduite du total pour une commande. */
function lineTax(line: {
  quantity: Prisma.Decimal;
  lineTotal: Prisma.Decimal;
  unitPrice?: Prisma.Decimal;
  discount?: Prisma.Decimal;
  taxAmount?: Prisma.Decimal;
}): Prisma.Decimal {
  if (line.taxAmount) return line.taxAmount;
  if (!line.unitPrice) return new Prisma.Decimal(0);
  const net = line.quantity.times(line.unitPrice).minus(line.discount ?? 0);
  return line.lineTotal.minus(net.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP));
}

import { bestEffort } from './best-effort';

@Injectable()
export class SalesRecordsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pdf: SalesDocumentsService,
  ) {}

  private async visible(actorId: string, storeIds: string[]): Promise<void> {
    const allowed = new Set(await accessibleActiveStoreIds(this.prisma, actorId));
    if (!storeIds.length || storeIds.some((id) => !allowed.has(id)))
      throw new ForbiddenException('Accès aux magasins refusé.');
  }

  private async ownedSource(actorId: string, kind: string, sourceId: string) {
    const scope = await commercialScope(this.prisma, actorId);
    if (!scope.commercialId) return;
    const count =
      kind === 'PROFORMA'
        ? await this.prisma.proforma.count({ where: { id: sourceId, ...scope } })
        : kind === 'ORDER'
          ? await this.prisma.salesOrder.count({ where: { id: sourceId, ...scope } })
          : kind === 'INVOICE'
            ? await this.prisma.invoice.count({ where: { id: sourceId, ...scope } })
            : kind === 'PAYMENT'
              ? await this.prisma.payment.count({ where: { id: sourceId, order: scope } })
              : 0;
    if (!count) throw new ForbiddenException('Document hors de votre portefeuille.');
  }

  /** Parmi ces documents, ceux que l’utilisateur a le droit de voir. */
  private async onlyOwned<T extends { sourceId: string }>(actorId: string, records: T[]): Promise<T[]> {
    const scope = await commercialScope(this.prisma, actorId);
    if (!scope.commercialId || !records.length) return records;
    const id = { in: records.map((record) => record.sourceId) };
    const found = await Promise.all([
      this.prisma.proforma.findMany({ where: { id, ...scope }, select: { id: true } }),
      this.prisma.salesOrder.findMany({ where: { id, ...scope }, select: { id: true } }),
      this.prisma.invoice.findMany({ where: { id, ...scope }, select: { id: true } }),
      this.prisma.payment.findMany({ where: { id, order: scope }, select: { id: true } }),
    ]);
    const owned = new Set(found.flat().map((document) => document.id));
    return records.filter((record) => owned.has(record.sourceId));
  }

  /** Le ticket unique d’une vente : la commande, avec les modes de règlement encaissés. */
  async createTicket(orderId: string, actorId: string) {
    await this.ownedSource(actorId, 'ORDER', orderId);
    const sourceType = 'ORDER';
    const sourceId = orderId;
    const existing = await this.prisma.cashTicket.findUnique({
      where: { sourceType_sourceId: { sourceType, sourceId } },
    });
    if (existing) {
      await this.visible(actorId, existing.storeIds);
      return existing;
    }
    const order = await this.prisma.salesOrder.findUnique({
      where: { id: orderId },
      include: {
        customer: true,
        lines: { include: { product: true } },
        payments: {
          where: { reversals: { none: {} } },
          orderBy: { installmentNumber: 'asc' },
          include: { receivedBy: { select: { fullName: true } } },
        },
      },
    });
    if (!order) throw new NotFoundException('Opération introuvable.');
    const storeIds = [...new Set(order.lines.map((line) => line.storeId))];
    await this.visible(actorId, storeIds);
    const last = order.payments.at(-1);
    const date = last?.receivedAt ?? order.createdAt;
    const businessDate = dakarDate(date);
    const [company, cashier] = await Promise.all([
      this.prisma.companySettings.findFirst({
        orderBy: { revision: 'desc' },
        select: {
          tradeName: true,
          legalName: true,
          address: true,
          phone: true,
          taxId: true,
          registrationNumber: true,
        },
      }),
      this.prisma.user.findUnique({ where: { id: actorId }, select: { fullName: true } }),
    ]);
    const sum = (values: Prisma.Decimal[]) =>
      values.reduce((total, value) => total.plus(value), new Prisma.Decimal(0));
    const paid = sum(order.payments.map((payment) => payment.amount));
    const credited = order.total.minus(paid);
    const discount = sum(order.lines.map((line) => line.discount ?? new Prisma.Decimal(0)));
    const snapshot = {
      type: sourceType,
      reference: order.number,
      customer: order.customer.name,
      amount: order.total.toFixed(2),
      orderTotal: null,
      method: [...new Set(order.payments.map((payment) => payment.method))].join(' + ') || null,
      totalTax: sum(order.lines.map(lineTax)).toFixed(2),
      discount: discount.gt(0) ? discount.toFixed(2) : null,
      remaining: '0.00',
      credited: paid.gt(0) && credited.gt(0) ? credited.toFixed(2) : null,
      company: company ?? null,
      cashier: last?.receivedBy?.fullName ?? cashier?.fullName ?? '',
      issuedAt: date.toISOString(),
      lines: order.lines.map((line) => ({
        name: line.product.name,
        quantity: line.quantity.toFixed(3),
        total: line.lineTotal.toFixed(2),
      })),
    };
    return this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`cash-ticket-${businessDate}`}))`;
        const repeated = await tx.cashTicket.findUnique({
          where: { sourceType_sourceId: { sourceType, sourceId } },
        });
        if (repeated) return repeated;
        const last = await tx.cashTicket.findFirst({
          where: { businessDate },
          orderBy: { sequence: 'desc' },
          select: { sequence: true },
        });
        const sequence = (last?.sequence ?? 0) + 1;
        const ticket = await tx.cashTicket.create({
          data: {
            sourceType,
            sourceId,
            businessDate,
            sequence,
            number: `TC-${businessDate.replaceAll('-', '')}-${String(sequence).padStart(4, '0')}`,
            storeIds,
            snapshot,
          },
        });
        await tx.auditLog.create({
          data: {
            actorId,
            action: 'CASH_TICKET_CREATED',
            entityType: 'CashTicket',
            entityId: ticket.id,
            ...(storeIds.length === 1 ? { storeId: storeIds[0] } : {}),
            payload: {
              number: ticket.number,
              sourceType,
              sourceId,
              reference: snapshot.reference,
              amount: snapshot.amount,
              storeIds,
            },
          },
        });
        return ticket;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }

  /** Une vente est soldée quand les règlements et les avoirs couvrent son total. */
  private async isPaid(orderId: string): Promise<boolean> {
    const order = await this.prisma.salesOrder.findUnique({
      where: { id: orderId },
      select: {
        paymentStatus: true,
        total: true,
        amountPaid: true,
        invoices: { where: { status: 'ISSUED' }, select: { creditNotes: { select: { amount: true } } } },
      },
    });
    if (!order) return false;
    if (order.paymentStatus === 'PAID') return true;
    const credits = (order.invoices ?? []).flatMap((invoice) => invoice.creditNotes);
    if (!credits.length || !order.amountPaid.gt(0)) return false;
    return order.amountPaid
      .plus(credits.reduce((sum, note) => sum.plus(note.amount), new Prisma.Decimal(0)))
      .gte(order.total);
  }

  /** Archive le PDF des factures émises, puis crée le ticket d’une vente soldée. */
  async ticketIfPaid(orderId: string, actorId: string) {
    if (!(await this.isPaid(orderId))) return null;
    await bestEffort(this.archiveOrderInvoices(orderId, actorId), `Archive des factures de ${orderId}`);
    return this.createTicket(orderId, actorId);
  }

  private async archiveOrderInvoices(orderId: string, actorId: string) {
    const invoices = await this.prisma.invoice.findMany({
      where: { orderId, status: 'ISSUED' },
      select: { id: true },
    });
    for (const invoice of invoices) await this.archive('INVOICE', invoice.id, actorId);
  }

  async orderTicket(orderId: string, actorId: string) {
    await this.ownedSource(actorId, 'ORDER', orderId);
    const order = await this.prisma.salesOrder.findFirst({
      where: { id: orderId },
      select: { id: true, status: true },
    });
    if (!order) throw new NotFoundException('Commande introuvable.');
    return this.printable(order, actorId);
  }

  /** Ticket de la commande issue d’un devis, créé s’il manque. */
  async proformaTicket(proformaId: string, actorId: string) {
    await this.ownedSource(actorId, 'PROFORMA', proformaId);
    const order = await this.prisma.salesOrder.findFirst({
      where: { proformaId },
      select: { id: true, status: true },
    });
    if (!order) throw new NotFoundException('Ce devis n’a pas encore de commande : validez-le d’abord.');
    return this.printable(order, actorId);
  }

  private async printable(order: { id: string; status: string }, actorId: string) {
    if (!(await this.isPaid(order.id)))
      throw new ConflictException('Le ticket est disponible une fois la vente entièrement payée.');
    const ticket = await this.createTicket(order.id, actorId);
    return { ...ticket, cancelled: order.status === 'CANCELLED' };
  }

  async tickets(day: string, actorId: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new BadRequestException('Date invalide.');
    const allowed = new Set(await accessibleActiveStoreIds(this.prisma, actorId));
    const records = await this.prisma.cashTicket.findMany({
      where: { businessDate: day },
      orderBy: { sequence: 'asc' },
    });
    const visible = await this.onlyOwned(
      actorId,
      records.filter((record) => record.storeIds.length && record.storeIds.every((id) => allowed.has(id))),
    );
    const cancelled = await this.cancelledSources(visible);
    return visible.map((record) => ({ ...record, cancelled: cancelled.has(record.sourceId) }));
  }

  /** Sources annulées ou contrepassées après l'émission de leur ticket. */
  private async cancelledSources(records: { sourceType: string; sourceId: string }[]): Promise<Set<string>> {
    const ids = (type: string) =>
      records.filter((record) => record.sourceType === type).map((record) => record.sourceId);
    const [reversals, orders, invoices] = await Promise.all([
      this.prisma.paymentReversal.findMany({
        where: { paymentId: { in: ids('PAYMENT') } },
        select: { paymentId: true },
      }),
      this.prisma.salesOrder.findMany({
        where: {
          id: { in: ids('ORDER') },
          OR: [
            { status: 'CANCELLED' },
            { paymentStatus: { not: 'PAID' }, payments: { some: { reversals: { some: {} } } } },
          ],
        },
        select: { id: true },
      }),
      this.prisma.invoice.findMany({
        where: { id: { in: ids('INVOICE') }, status: 'CANCELLED' },
        select: { id: true },
      }),
    ]);
    return new Set([
      ...reversals.map((row) => row.paymentId),
      ...orders.concat(invoices).map((row) => row.id),
    ]);
  }

  /** Recrée les tickets manquants des ventes soldées. */
  async syncTickets(actorId: string) {
    const scope = await commercialScope(this.prisma, actorId);
    const orders = await this.prisma.salesOrder.findMany({
      where: { ...scope, paymentStatus: 'PAID', status: { not: 'CANCELLED' } },
      orderBy: { createdAt: 'asc' },
      select: { id: true },
    });
    let saved = 0;
    for (const order of orders) {
      try {
        const existing = await this.prisma.cashTicket.findUnique({
          where: { sourceType_sourceId: { sourceType: 'ORDER', sourceId: order.id } },
          select: { id: true },
        });
        if (!existing) {
          await this.createTicket(order.id, actorId);
          saved++;
        }
      } catch (error) {
        if (!(error instanceof ForbiddenException) && !(error instanceof NotFoundException)) throw error;
      }
    }
    return { saved };
  }

  async ticket(id: string, actorId: string) {
    const record = await this.prisma.cashTicket.findUnique({ where: { id } });
    if (!record) throw new NotFoundException('Ticket introuvable.');
    await this.ownedSource(actorId, record.sourceType, record.sourceId);
    await this.visible(actorId, record.storeIds);
    return record;
  }

  async archive(kind: ArchiveKind, sourceId: string, actorId: string) {
    await this.ownedSource(actorId, kind, sourceId);
    const existing = await this.prisma.archivedSalesPdf.findUnique({
      where: { kind_sourceId: { kind, sourceId } },
    });
    if (existing) {
      await this.visible(actorId, existing.storeIds);
      return existing.id;
    }
    const document =
      kind === 'PROFORMA'
        ? await this.prisma.proforma.findUnique({
            where: { id: sourceId },
            select: { number: true, status: true, issuedAt: true, lines: { select: { storeId: true } } },
          })
        : await this.prisma.invoice.findUnique({
            where: { id: sourceId },
            select: {
              number: true,
              status: true,
              issuedAt: true,
              order: { select: { lines: { select: { storeId: true } } } },
            },
          });
    if (!document || !document.issuedAt) throw new NotFoundException('Document émis introuvable.');
    const storeIds = [
      ...new Set(
        kind === 'PROFORMA'
          ? (document as { lines: { storeId: string }[] }).lines.map((line) => line.storeId)
          : ((document as { order: { lines: { storeId: string }[] } | null }).order?.lines.map(
              (line) => line.storeId,
            ) ?? []),
      ),
    ];
    await this.visible(actorId, storeIds);
    const content = await this.pdf.download(kind, sourceId, actorId);
    const saved = await this.prisma.archivedSalesPdf.upsert({
      where: { kind_sourceId: { kind, sourceId } },
      create: { kind, sourceId, number: document.number, storeIds, content: Uint8Array.from(content) },
      update: {},
      select: { id: true },
    });
    return saved.id;
  }

  async archives(actorId: string) {
    const allowed = new Set(await accessibleActiveStoreIds(this.prisma, actorId));
    const records = await this.prisma.archivedSalesPdf.findMany({
      orderBy: { createdAt: 'desc' },
      select: { id: true, kind: true, number: true, sourceId: true, storeIds: true, createdAt: true },
    });
    return this.onlyOwned(
      actorId,
      records.filter((record) => record.storeIds.length && record.storeIds.every((id) => allowed.has(id))),
    );
  }

  async syncArchives(actorId: string) {
    const scope = await commercialScope(this.prisma, actorId);
    const [proformas, invoices] = await Promise.all([
      this.prisma.proforma.findMany({ where: { ...scope, issuedAt: { not: null } }, select: { id: true } }),
      this.prisma.invoice.findMany({ where: { ...scope, issuedAt: { not: null } }, select: { id: true } }),
    ]);
    let saved = 0;
    for (const { kind, id } of [
      ...proformas.map((item) => ({ kind: 'PROFORMA' as const, id: item.id })),
      ...invoices.map((item) => ({ kind: 'INVOICE' as const, id: item.id })),
    ]) {
      try {
        const existed = await this.prisma.archivedSalesPdf.findUnique({
          where: { kind_sourceId: { kind, sourceId: id } },
          select: { id: true },
        });
        if (!existed) {
          await this.archive(kind, id, actorId);
          saved++;
        }
      } catch (error) {
        if (!(error instanceof ForbiddenException) && !(error instanceof NotFoundException)) throw error;
      }
    }
    return { saved };
  }

  async archivedPdf(id: string, actorId: string) {
    const record = await this.prisma.archivedSalesPdf.findUnique({ where: { id } });
    if (!record) throw new NotFoundException('Archive introuvable.');
    await this.ownedSource(actorId, record.kind, record.sourceId);
    await this.visible(actorId, record.storeIds);
    return {
      content: Buffer.from(record.content),
      filename: `${record.kind === 'PROFORMA' ? 'devis' : 'facture'}-${record.number.replace(/[^a-z0-9-]/gi, '-')}.pdf`,
    };
  }
}
