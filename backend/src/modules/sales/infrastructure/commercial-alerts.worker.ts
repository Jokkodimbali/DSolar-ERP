import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { OPEN_RECEIVABLES } from './commercial-performance';

const EVERY_MS = 60_000;
const BATCH = 100;

/**
 * Signale une seule fois chaque relance arrivée à sa date et chaque échéance dépassée.
 * L’alerte est une ligne du journal : le flux de notifications la diffuse dans les secondes qui suivent.
 */
@Injectable()
export class CommercialAlertsWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(CommercialAlertsWorker.name);
  private timer?: ReturnType<typeof setInterval>;
  private active?: Promise<void>;

  constructor(private readonly prisma: PrismaService) {}

  onModuleInit() {
    if (process.env.NODE_ENV === 'test' || process.env.COMMERCIAL_ALERTS_WORKER === 'false') return;
    this.tick();
    this.timer = setInterval(() => this.tick(), EVERY_MS);
    this.timer.unref();
  }

  async onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
    await this.active;
  }

  private tick() {
    if (this.active) return;
    this.active = this.run(new Date())
      .then(() => undefined)
      .catch((error: unknown) =>
        this.logger.error(
          'Échec du contrôle des relances et des échéances.' +
            (error instanceof Prisma.PrismaClientKnownRequestError ? ` (Prisma ${error.code})` : ''),
        ),
      )
      .finally(() => {
        this.active = undefined;
      });
  }

  async run(now: Date): Promise<number> {
    return (await this.dueReminders(now)) + (await this.overdueOrders(now));
  }

  private dueReminders(now: Date) {
    return this.prisma.$transaction(async (tx) => {
      const due = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM "CommercialReminder"
        WHERE "completedAt" IS NULL AND "notifiedAt" IS NULL AND "dueAt" <= ${now}
        ORDER BY "dueAt" LIMIT ${BATCH} FOR UPDATE SKIP LOCKED`;
      if (!due.length) return 0;
      const ids = due.map((row) => row.id);
      const reminders = await tx.commercialReminder.findMany({
        where: { id: { in: ids } },
        include: { customer: { select: { name: true } } },
      });
      await tx.commercialReminder.updateMany({ where: { id: { in: ids } }, data: { notifiedAt: now } });
      await tx.auditLog.createMany({
        data: reminders.map((item) => ({
          action: 'CUSTOMER_REMINDER_DUE',
          entityType: 'CommercialReminder',
          entityId: item.id,
          payload: {
            commercialId: item.commercialId,
            customer: item.customer.name,
            note: item.note,
            ...(item.orderId ? { orderId: item.orderId } : {}),
          },
        })),
      });
      return reminders.length;
    });
  }

  private overdueOrders(now: Date) {
    return this.prisma.$transaction(async (tx) => {
      const late = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM "SalesOrder"
        WHERE "paymentDueAt" < ${now} AND "overdueNotifiedAt" IS NULL AND "paymentStatus" <> 'PAID'
          AND status IN ('CONFIRMED', 'PARTIALLY_DELIVERED', 'DELIVERED')
        ORDER BY "paymentDueAt" LIMIT ${BATCH} FOR UPDATE SKIP LOCKED`;
      if (!late.length) return 0;
      const ids = late.map((row) => row.id);
      const orders = await tx.$queryRaw<
        Array<{
          id: string;
          number: string;
          owner: string | null;
          customer: string;
          outstanding: Prisma.Decimal;
        }>
      >(Prisma.sql`
        SELECT debt.id, debt.number, debt.owner, k.name AS customer, debt.outstanding
        FROM (${OPEN_RECEIVABLES}) debt JOIN "Customer" k ON k.id = debt."customerId"
        WHERE debt.outstanding > 0 AND debt.id = ANY(${ids}::uuid[])`);
      await tx.salesOrder.updateMany({ where: { id: { in: ids } }, data: { overdueNotifiedAt: now } });
      await tx.auditLog.createMany({
        data: orders.map((order) => ({
          action: 'PAYMENT_OVERDUE',
          entityType: 'SalesOrder',
          entityId: order.id,
          payload: {
            commercialId: order.owner,
            number: order.number,
            customer: order.customer,
            outstanding: order.outstanding.toFixed(2),
          },
        })),
      });
      return orders.length;
    });
  }
}
