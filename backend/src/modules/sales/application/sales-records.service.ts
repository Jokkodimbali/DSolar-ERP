import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { accessibleActiveStoreIds } from '../../../infrastructure/prisma/store-access';
import { SalesDocumentsService } from './sales-documents.service';

type TicketSource = 'ORDER' | 'INVOICE' | 'PAYMENT';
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

/** Avoirs émis sur la commande avant ce règlement. */
function creditedBefore(payment: {
  receivedAt: Date;
  order: { invoices?: { creditNotes: { amount: Prisma.Decimal; issuedAt: Date | null }[] }[] };
}): Prisma.Decimal {
  return (payment.order.invoices ?? [])
    .flatMap((invoice) => invoice.creditNotes)
    .filter((note) => note.issuedAt && note.issuedAt <= payment.receivedAt)
    .reduce((sum, note) => sum.plus(note.amount), new Prisma.Decimal(0));
}

/** Reste dû sur la commande juste après ce règlement, sans les versements suivants. */
function remainingAfter(payment: {
  installmentNumber: number;
  receivedAt: Date;
  order: {
    total: Prisma.Decimal;
    invoices?: { creditNotes: { amount: Prisma.Decimal; issuedAt: Date | null }[] }[];
    payments?: { installmentNumber: number; amount: Prisma.Decimal; reversals: { createdAt: Date }[] }[];
  };
}): Prisma.Decimal {
  const paid = (payment.order.payments ?? [])
    .filter(
      (item) =>
        item.installmentNumber <= payment.installmentNumber &&
        !item.reversals.some((reversal) => reversal.createdAt <= payment.receivedAt),
    )
    .reduce((sum, item) => sum.plus(item.amount), new Prisma.Decimal(0));
  return Prisma.Decimal.max(payment.order.total.minus(creditedBefore(payment)).minus(paid), 0);
}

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

  async createTicket(sourceType: TicketSource, sourceId: string, actorId: string) {
    const existing = await this.prisma.cashTicket.findUnique({
      where: { sourceType_sourceId: { sourceType, sourceId } },
    });
    if (existing) {
      await this.visible(actorId, existing.storeIds);
      return existing;
    }
    const order =
      sourceType === 'ORDER'
        ? await this.prisma.salesOrder.findUnique({
            where: { id: sourceId },
            include: { customer: true, lines: { include: { product: true } } },
          })
        : null;
    const invoice =
      sourceType === 'INVOICE'
        ? await this.prisma.invoice.findUnique({
            where: { id: sourceId },
            include: {
              customer: true,
              lines: { include: { product: true } },
              order: { include: { lines: true } },
            },
          })
        : null;
    const payment =
      sourceType === 'PAYMENT'
        ? await this.prisma.payment.findUnique({
            where: { id: sourceId },
            include: {
              receivedBy: { select: { fullName: true } },
              order: {
                include: {
                  customer: true,
                  lines: { include: { product: true } },
                  payments: {
                    select: {
                      installmentNumber: true,
                      amount: true,
                      reversals: { select: { createdAt: true } },
                    },
                  },
                  invoices: {
                    where: { status: 'ISSUED' },
                    select: { creditNotes: { select: { amount: true, issuedAt: true } } },
                  },
                },
              },
            },
          })
        : null;
    if (!order && !invoice && !payment) throw new NotFoundException('Opération introuvable.');
    const lines = order?.lines ?? invoice?.lines ?? payment?.order.lines ?? [];
    const storeIds = [
      ...new Set(
        order?.lines.map((line) => line.storeId) ??
          invoice?.order?.lines.map((line) => line.storeId) ??
          payment?.order.lines.map((line) => line.storeId) ??
          [],
      ),
    ];
    await this.visible(actorId, storeIds);
    const date = order?.createdAt ?? invoice?.issuedAt ?? payment?.receivedAt ?? new Date();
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
    const snapshot = {
      type: sourceType,
      reference: order?.number ?? invoice?.number ?? payment?.order.number ?? '',
      customer: order?.customer.name ?? invoice?.customer.name ?? payment?.order.customer.name ?? '',
      amount: (order?.total ?? invoice?.totalTtc ?? payment?.amount)?.toFixed(2) ?? '0.00',
      orderTotal: payment?.order.total.toFixed(2) ?? null,
      method: payment?.method ?? null,
      totalTax: (order?.lines ?? invoice?.lines ?? payment?.order.lines ?? [])
        .reduce((sum, line) => sum.plus(lineTax(line)), new Prisma.Decimal(0))
        .toFixed(2),
      remaining: payment ? remainingAfter(payment).toFixed(2) : null,
      credited: payment && creditedBefore(payment).gt(0) ? creditedBefore(payment).toFixed(2) : null,
      company: company ?? null,
      cashier: payment?.receivedBy?.fullName ?? cashier?.fullName ?? '',
      issuedAt: date.toISOString(),
      lines: lines.map((line) => ({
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

  /** Ticket de la commande issue d’un devis, créé s’il manque. */
  async proformaTicket(proformaId: string, actorId: string) {
    const order = await this.prisma.salesOrder.findFirst({
      where: { proformaId },
      select: { id: true, status: true },
    });
    if (!order) throw new NotFoundException('Ce devis n’a pas encore de commande : validez-le d’abord.');
    const ticket = await this.createTicket('ORDER', order.id, actorId);
    return { ...ticket, cancelled: order.status === 'CANCELLED' };
  }

  async tickets(day: string, actorId: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new BadRequestException('Date invalide.');
    const allowed = new Set(await accessibleActiveStoreIds(this.prisma, actorId));
    const records = await this.prisma.cashTicket.findMany({
      where: { businessDate: day },
      orderBy: { sequence: 'asc' },
    });
    const visible = records.filter(
      (record) => record.storeIds.length && record.storeIds.every((id) => allowed.has(id)),
    );
    const cancelled = await this.cancelledSources(visible);
    return visible.map((record) => ({ ...record, cancelled: cancelled.has(record.sourceId) }));
  }

  /** Sources annulées ou contrepassées après l'émission de leur ticket. */
  private async cancelledSources(records: { sourceType: string; sourceId: string }[]): Promise<Set<string>> {
    const ids = (type: TicketSource) =>
      records.filter((record) => record.sourceType === type).map((record) => record.sourceId);
    const [reversals, orders, invoices] = await Promise.all([
      this.prisma.paymentReversal.findMany({
        where: { paymentId: { in: ids('PAYMENT') } },
        select: { paymentId: true },
      }),
      this.prisma.salesOrder.findMany({
        where: { id: { in: ids('ORDER') }, status: 'CANCELLED' },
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

  async syncTickets(actorId: string) {
    const [orders, invoices, payments] = await Promise.all([
      this.prisma.salesOrder.findMany({ select: { id: true, createdAt: true } }),
      this.prisma.invoice.findMany({
        where: { issuedAt: { not: null } },
        select: { id: true, issuedAt: true },
      }),
      this.prisma.payment.findMany({ select: { id: true, receivedAt: true } }),
    ]);
    const sources = [
      ...orders.map((item) => ({ type: 'ORDER' as const, id: item.id, date: item.createdAt })),
      ...invoices
        .filter((item) => item.issuedAt)
        .map((item) => ({ type: 'INVOICE' as const, id: item.id, date: item.issuedAt! })),
      ...payments.map((item) => ({ type: 'PAYMENT' as const, id: item.id, date: item.receivedAt })),
    ].sort((a, b) => a.date.getTime() - b.date.getTime());
    let saved = 0;
    for (const item of sources) {
      try {
        const existing = await this.prisma.cashTicket.findUnique({
          where: { sourceType_sourceId: { sourceType: item.type, sourceId: item.id } },
          select: { id: true },
        });
        if (!existing) {
          await this.createTicket(item.type, item.id, actorId);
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
    await this.visible(actorId, record.storeIds);
    return record;
  }

  async archive(kind: ArchiveKind, sourceId: string, actorId: string) {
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
    return records.filter(
      (record) => record.storeIds.length && record.storeIds.every((id) => allowed.has(id)),
    );
  }

  async syncArchives(actorId: string) {
    const [proformas, invoices] = await Promise.all([
      this.prisma.proforma.findMany({ where: { issuedAt: { not: null } }, select: { id: true } }),
      this.prisma.invoice.findMany({ where: { issuedAt: { not: null } }, select: { id: true } }),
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
    await this.visible(actorId, record.storeIds);
    return {
      content: Buffer.from(record.content),
      filename: `${record.kind === 'PROFORMA' ? 'devis' : 'facture'}-${record.number.replace(/[^a-z0-9-]/gi, '-')}.pdf`,
    };
  }
}
