import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { retryWriteConflict } from '../../../infrastructure/prisma/retry-write-conflict';
import { calendarDay } from './calendar-day';
import { assertCommercialOwner, commercialScope, lockCustomer } from '../infrastructure/commercial-scope';
import {
  PerformanceRow,
  readPerformance,
  readReceivables,
  readReceivableTotals,
  ReceivableTotal,
} from '../infrastructure/commercial-performance';
import { SALES_TRANSACTION } from '../infrastructure/sales-transaction';

const LISTED = 50;
const CHART_MONTHS = 6;
const MONTH = /^20\d{2}-(0[1-9]|1[0-2])$/;

type Goal = { revenueTarget: Prisma.Decimal; ordersTarget: number; collectionTarget: Prisma.Decimal };
export interface GoalInput {
  month: string;
  revenue: string;
  sales: number;
  collected: string;
}

function monthStart(month: string): Date {
  if (!MONTH.test(month)) throw new BadRequestException('Mois invalide. Format attendu : AAAA-MM.');
  return new Date(`${month}-01T00:00:00.000Z`);
}
const shifted = (date: Date, months: number) =>
  new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, 1));
const add = (values: Prisma.Decimal[]) =>
  values.reduce((total, value) => total.plus(value), new Prisma.Decimal(0)).toFixed(2);
const count = (values: number[]) => values.reduce((total, value) => total + value, 0);

function figures(rows: PerformanceRow[], debts: ReceivableTotal[], goals: Goal[]) {
  const proformas = count(rows.map((row) => row.proformas));
  const converted = count(rows.map((row) => row.converted));
  return {
    revenue: add(rows.map((row) => row.revenue)),
    sales: count(rows.map((row) => row.sales)),
    salesAmount: add(rows.map((row) => row.salesAmount)),
    collected: add(rows.map((row) => row.collected)),
    outstanding: add(debts.map((debt) => debt.outstanding)),
    overdue: add(debts.map((debt) => debt.overdue)),
    proformas,
    converted,
    conversionRate: proformas ? Math.round((converted * 1000) / proformas) / 10 : 0,
    targets: {
      revenue: add(goals.map((goal) => goal.revenueTarget)),
      sales: count(goals.map((goal) => goal.ordersTarget)),
      collected: add(goals.map((goal) => goal.collectionTarget)),
    },
  };
}

/** Tableau de bord, objectifs, échéances et relances des commerciaux. */
@Injectable()
export class CommercialWorkspaceService {
  constructor(private readonly prisma: PrismaService) {}

  private async assertAdmin(actorId: string) {
    if ((await commercialScope(this.prisma, actorId)).commercialId)
      throw new ForbiddenException('Action réservée à l’administrateur.');
  }

  private async activeCommercial(id: string) {
    const user = await this.prisma.user.findFirst({
      where: { id, status: 'ACTIVE', roles: { some: { role: { code: 'COMMERCIAL' } } } },
      select: { id: true, fullName: true },
    });
    if (!user) throw new NotFoundException('Commercial actif introuvable.');
    return user;
  }

  async dashboard(actorId: string, month: string, requested?: string) {
    const start = monthStart(month);
    const scope = await commercialScope(this.prisma, actorId);
    if (scope.commercialId && requested && requested !== actorId)
      throw new ForbiddenException('Ce portefeuille appartient à un autre commercial.');
    const ownerId = scope.commercialId ?? requested;
    const team = !ownerId;
    const now = new Date();
    const [performance, debts, receivables, goals, reminders, siteOrdersManaged] = await Promise.all([
      readPerformance(this.prisma, shifted(start, 1 - CHART_MONTHS), shifted(start, 1), ownerId),
      readReceivableTotals(this.prisma, now, ownerId),
      readReceivables(this.prisma, LISTED, ownerId),
      this.prisma.commercialGoal.findMany({
        where: { month: start, ...(ownerId ? { commercialId: ownerId } : {}) },
      }),
      this.prisma.commercialReminder.findMany({
        where: { ...(ownerId ? { commercialId: ownerId } : {}), completedAt: null },
        orderBy: [{ dueAt: 'asc' }, { id: 'asc' }],
        take: LISTED,
        include: {
          customer: { select: { name: true, phone: true } },
          order: { select: { number: true } },
          commercial: { select: { fullName: true } },
        },
      }),
      this.prisma.auditLog.count({
        where: {
          action: 'SITE_ORDER_CLAIMED',
          entityType: 'Proforma',
          createdAt: { gte: start, lt: shifted(start, 1) },
          ...(ownerId
            ? { actorId: ownerId }
            : { actor: { roles: { some: { role: { code: 'COMMERCIAL' } } } } }),
        },
      }),
    ]);
    const current = performance.filter((row) => row.month === month);
    return {
      month,
      commercialId: ownerId ?? null,
      siteOrdersManaged,
      currency: 'XOF',
      ...figures(current, debts, goals),
      monthly: Array.from({ length: CHART_MONTHS }, (_, index) => {
        const key = shifted(start, index + 1 - CHART_MONTHS)
          .toISOString()
          .slice(0, 7);
        const rows = performance.filter((row) => row.month === key);
        return {
          month: key,
          revenue: add(rows.map((row) => row.revenue)),
          collected: add(rows.map((row) => row.collected)),
          sales: count(rows.map((row) => row.sales)),
        };
      }),
      receivablesTotal: count(debts.map((debt) => debt.count)),
      receivables: receivables.map((row) => ({
        ...row,
        outstanding: row.outstanding.toFixed(2),
        overdue: !!row.dueAt && row.dueAt < now,
      })),
      reminders: reminders.map((item) => ({
        id: item.id,
        customerId: item.customerId,
        customer: item.customer.name,
        phone: item.customer.phone,
        commercial: item.commercial.fullName,
        orderId: item.orderId,
        order: item.order?.number ?? null,
        dueAt: item.dueAt,
        note: item.note,
      })),
      team: team ? await this.team(current, debts, goals) : [],
    };
  }

  /** Une ligne par commercial, et une ligne « sans commercial » pour que le total soit complet. */
  private async team(
    performance: PerformanceRow[],
    debts: ReceivableTotal[],
    goals: Array<Goal & { commercialId: string }>,
  ) {
    const involved = [...performance, ...debts, ...goals].flatMap((row) => row.commercialId ?? []);
    const users = await this.prisma.user.findMany({
      where: {
        OR: [
          { status: 'ACTIVE', roles: { some: { role: { code: 'COMMERCIAL' } } } },
          { id: { in: [...new Set(involved)] } },
        ],
      },
      select: { id: true, fullName: true, status: true },
      orderBy: [{ fullName: 'asc' }, { id: 'asc' }],
    });
    const of = (id: string | null) => ({
      commercialId: id,
      ...figures(
        performance.filter((row) => row.commercialId === id),
        debts.filter((row) => row.commercialId === id),
        goals.filter((row) => row.commercialId === id),
      ),
    });
    const rows = users.map((user) => ({
      name: user.fullName,
      active: user.status === 'ACTIVE',
      ...of(user.id),
    }));
    return [...performance, ...debts].some((row) => row.commercialId === null)
      ? [...rows, { name: null, active: true, ...of(null) }]
      : rows;
  }

  async setGoal(actorId: string, commercialId: string, input: GoalInput) {
    await this.assertAdmin(actorId);
    const month = monthStart(input.month);
    const commercial = await this.activeCommercial(commercialId);
    const targets = {
      revenueTarget: new Prisma.Decimal(input.revenue),
      ordersTarget: input.sales,
      collectionTarget: new Prisma.Decimal(input.collected),
    };
    return this.prisma.$transaction(async (tx) => {
      const goal = await tx.commercialGoal.upsert({
        where: { commercialId_month: { commercialId, month } },
        create: { commercialId, month, ...targets },
        update: targets,
      });
      await tx.auditLog.create({
        data: {
          actorId,
          action: 'COMMERCIAL_GOAL_UPDATED',
          entityType: 'CommercialGoal',
          entityId: goal.id,
          payload: { commercialId, commercialName: commercial.fullName, ...input },
        },
      });
      return goal;
    });
  }

  /**
   * Confie un client à un commercial. Les devis et commandes en cours de l’ancien responsable, avec leurs
   * factures, le suivent, ainsi que ceux d’un commercial désactivé et ceux sans vendeur. Une vente soldée, ou
   * faite par un autre commercial actif, reste à celui qui l’a faite.
   */
  async assignCustomer(actorId: string, customerId: string, commercialId: string) {
    await this.assertAdmin(actorId);
    const commercial = await this.activeCommercial(commercialId);
    return retryWriteConflict(() =>
      this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Customer" WHERE id = ${customerId}::uuid FOR NO KEY UPDATE`;
        const customer = await tx.customer.findUnique({ where: { id: customerId } });
        if (!customer) throw new NotFoundException('Client introuvable.');
        // Attend les validations et les encaissements en cours, pour confier aussi ce qu’ils viennent de créer.
        await tx.$queryRaw`SELECT id FROM "Proforma" WHERE "customerId" = ${customerId}::uuid ORDER BY id FOR NO KEY UPDATE`;
        await tx.$queryRaw`SELECT id FROM "SalesOrder" WHERE "customerId" = ${customerId}::uuid ORDER BY id FOR NO KEY UPDATE`;
        const data = { commercialId };
        await tx.customer.update({ where: { id: customerId }, data });
        const followed = {
          OR: [
            { commercialId: customer.commercialId },
            { commercial: { is: { status: 'DISABLED' as const } } },
          ],
        };
        const openOrder: Prisma.SalesOrderWhereInput = {
          paymentStatus: { not: 'PAID' },
          status: { not: 'CANCELLED' },
        };
        await tx.proforma.updateMany({
          where: {
            customerId,
            OR: [
              { commercialId: null },
              { AND: [followed, { status: { in: ['DRAFT', 'ISSUED'] } }] },
              { AND: [followed, { salesOrders: { some: openOrder } }] },
            ],
          },
          data,
        });
        await tx.salesOrder.updateMany({
          where: { customerId, OR: [{ commercialId: null }, { AND: [followed, openOrder] }] },
          data,
        });
        await tx.invoice.updateMany({
          where: { customerId, OR: [{ commercialId: null }, { order: { commercialId } }] },
          data,
        });
        await tx.commercialReminder.updateMany({
          where: {
            customerId,
            completedAt: null,
            OR: [
              ...(customer.commercialId ? [{ commercialId: customer.commercialId }] : []),
              { commercial: { is: { status: 'DISABLED' } } },
            ],
          },
          data,
        });
        if (customer.commercialId !== commercialId)
          await tx.auditLog.create({
            data: {
              actorId,
              action: 'CUSTOMER_COMMERCIAL_ASSIGNED',
              entityType: 'Customer',
              entityId: customerId,
              payload: {
                commercialId,
                commercialName: commercial.fullName,
                previousCommercialId: customer.commercialId,
                customer: customer.name,
              },
            },
          });
        return { customerId, commercialId, commercial: commercial.fullName };
      }, SALES_TRANSACTION),
    );
  }

  createReminder(
    actorId: string,
    input: { customerId: string; orderId?: string; dueAt: string; note: string },
  ) {
    const { customerId, orderId } = input;
    const note = input.note.trim();
    const dueAt = calendarDay(input.dueAt, 'morning');
    if (!note) throw new BadRequestException('Écrivez une note pour cette relance.');
    if (input.dueAt < new Date().toISOString().slice(0, 10))
      throw new BadRequestException('La date de relance ne peut pas être passée.');
    return this.prisma.$transaction(async (tx) => {
      const customer = await lockCustomer(tx, customerId);
      if (!customer) throw new NotFoundException('Client introuvable.');
      const scope = await commercialScope(tx, actorId);
      const order = orderId
        ? await tx.salesOrder.findFirst({
            where: { id: orderId, customerId, ...scope },
            select: { commercialId: true },
          })
        : null;
      if (orderId && !order) throw new BadRequestException('Cette commande n’appartient pas à ce client.');
      // La relance revient au commercial qui l’écrit, sinon au vendeur de la commande ou au responsable du client.
      const commercialId = scope.commercialId ?? order?.commercialId ?? customer.commercialId;
      if (!commercialId) throw new BadRequestException('Attribuez d’abord ce client à un commercial.');
      const reminder = await tx.commercialReminder.create({
        data: { commercialId, customerId, orderId, dueAt, note },
      });
      await tx.auditLog.create({
        data: {
          actorId,
          action: 'CUSTOMER_REMINDER_CREATED',
          entityType: 'CommercialReminder',
          entityId: reminder.id,
          payload: { customer: customer.name, dueAt: input.dueAt, ...(orderId ? { orderId } : {}) },
        },
      });
      return reminder;
    });
  }

  completeReminder(actorId: string, id: string) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "CommercialReminder" WHERE id = ${id}::uuid FOR UPDATE`;
      const reminder = await tx.commercialReminder.findUnique({
        where: { id },
        include: { customer: { select: { name: true } } },
      });
      if (!reminder) throw new NotFoundException('Relance introuvable.');
      await assertCommercialOwner(tx, actorId, reminder.commercialId);
      const { customer, ...record } = reminder;
      if (record.completedAt) return record;
      const updated = await tx.commercialReminder.update({
        where: { id },
        data: { completedAt: new Date() },
      });
      await tx.auditLog.create({
        data: {
          actorId,
          action: 'CUSTOMER_REMINDER_COMPLETED',
          entityType: 'CommercialReminder',
          entityId: id,
          payload: { customer: customer.name, ...(record.orderId ? { orderId: record.orderId } : {}) },
        },
      });
      return updated;
    });
  }

  setPaymentDueAt(actorId: string, orderId: string, day: string) {
    const paymentDueAt = calendarDay(day, 'evening');
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "SalesOrder" WHERE id = ${orderId}::uuid FOR UPDATE`;
      const order = await tx.salesOrder.findUnique({ where: { id: orderId } });
      if (!order) throw new NotFoundException('Commande introuvable.');
      await assertCommercialOwner(tx, actorId, order.commercialId);
      if (order.status === 'CANCELLED' || order.paymentStatus === 'PAID')
        throw new BadRequestException('Cette commande n’a plus rien à encaisser.');
      await tx.auditLog.create({
        data: {
          actorId,
          action: 'SALES_ORDER_DUE_DATE_UPDATED',
          entityType: 'SalesOrder',
          entityId: orderId,
          payload: { number: order.number, dueAt: day },
        },
      });
      const updated = await tx.salesOrder.update({
        where: { id: orderId },
        data: { paymentDueAt, overdueNotifiedAt: null },
      });
      return { orderId, paymentDueAt: updated.paymentDueAt };
    });
  }
}
