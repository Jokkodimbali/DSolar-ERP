import { retryWriteConflict } from '../../../infrastructure/prisma/retry-write-conflict';
import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { NotificationsPort, NotificationFeed, NotificationQuery } from '../application/notifications.port';
import {
  ADMIN_EVENTS,
  NOTIFICATION_TITLES,
  PERSONAL_EVENTS,
  SALES_EVENTS,
  STORE_EVENTS,
  TRANSFER_EVENTS,
  notificationTitle,
} from '../domain/notification-events';
import { INTERNAL_ROLES } from '../../identity/domain/internal-permissions';

/** Commande à ouvrir depuis la notification, quand l’événement en concerne une. */
function orderIdOf(row: {
  action: string;
  entityType: string;
  entityId: string;
  payload: unknown;
}): string | null {
  if (
    row.entityType === 'Proforma' &&
    (row.action === 'SITE_ORDER_RECEIVED' || row.action === 'SITE_ORDER_FOR_COMMERCIAL')
  )
    return row.entityId;
  if (row.entityType === 'SalesOrder') return row.entityId;
  const payload = row.payload;
  if (!payload || typeof payload !== 'object' || !('orderId' in payload)) return null;
  return typeof payload.orderId === 'string' ? payload.orderId : null;
}

@Injectable()
export class PrismaNotificationsRepository implements NotificationsPort {
  constructor(private readonly prisma: PrismaService) {}

  private async scope(
    client: Pick<Prisma.TransactionClient, '$queryRaw'>,
    actorId: string,
  ): Promise<Prisma.AuditLogWhereInput> {
    const users = await client.$queryRaw<
      Array<{ roleCodes: string[]; permissions: string[]; stores: string[] }>
    >(
      Prisma.sql`
        SELECT
          ARRAY(
            SELECT DISTINCT r.code
            FROM "UserRole" AS ur
            INNER JOIN "Role" AS r ON r.id = ur."roleId"
            WHERE ur."userId" = u.id
          )::text[] AS "roleCodes",
          ARRAY(
            SELECT DISTINCT p.code
            FROM "UserRole" AS ur
            INNER JOIN "Role" AS r ON r.id = ur."roleId" AND r.code IN ('MAGASINIER', 'COMMERCIAL')
            INNER JOIN "RolePermission" AS rp ON rp."roleId" = r.id
            INNER JOIN "Permission" AS p ON p.id = rp."permissionId"
            WHERE ur."userId" = u.id
          )::text[] AS permissions,
          ARRAY(
            SELECT DISTINCT usa."storeId"::text
            FROM "UserStoreAccess" AS usa
            INNER JOIN "Store" AS s ON s.id = usa."storeId" AND s.status = 'ACTIVE'
            WHERE usa."userId" = u.id
            UNION
            SELECT s.id::text
            FROM "Store" AS s
            WHERE s.status = 'ACTIVE' AND EXISTS (
              SELECT 1 FROM "UserRole" AS ur
              INNER JOIN "Role" AS r ON r.id = ur."roleId" AND r.code = 'COMMERCIAL'
              WHERE ur."userId" = u.id
            )
          ) AS stores
        FROM "User" AS u
        WHERE u.id = ${actorId}::uuid AND u.status = 'ACTIVE'
      `,
    );
    const user = users[0];
    if (!user) throw new ForbiddenException('Compte inactif.');
    if (user.roleCodes.includes('ADMIN')) return { action: { in: Object.keys(ADMIN_EVENTS) } };
    if (!user.roleCodes.some((code) => (INTERNAL_ROLES as readonly string[]).includes(code)))
      throw new ForbiddenException('Rôle interne requis.');
    const permissions = new Set(user.permissions);
    const actions = permissions.has('inventory.read') ? Object.keys(STORE_EVENTS) : [];
    const stores = user.stores;
    return {
      OR: [
        { action: { in: actions }, storeId: { in: stores } },
        ...(permissions.has('sales.read')
          ? [
              {
                action: { in: [...Object.keys(SALES_EVENTS), ...Object.keys(PERSONAL_EVENTS)] },
                payload: { path: ['commercialId'], equals: actorId },
              },
            ]
          : []),
        ...(permissions.has('inventory.read') && stores.length
          ? [
              {
                action: { in: Object.keys(TRANSFER_EVENTS) },
                entityType: 'StockTransfer',
                OR: [
                  { storeId: { in: stores } },
                  ...stores.map((storeId) => ({ payload: { path: ['destinationId'], equals: storeId } })),
                ],
              },
            ]
          : []),
      ],
    };
  }

  async feed(actorId: string, query?: NotificationQuery): Promise<NotificationFeed> {
    const [where, settings] = await Promise.all([
      this.scope(this.prisma, actorId),
      this.prisma.companySettings.findFirst({
        orderBy: { revision: 'desc' },
        select: { notificationsEnabled: true, lowStockThreshold: true },
      }),
    ]);
    const page = query?.page ?? 1;
    const limit = query?.limit ?? 50;
    if (settings?.notificationsEnabled === false)
      return {
        enabled: false,
        unread: 0,
        items: [],
        ...(query ? { pagination: { page, limit, total: 0, pages: 0 } } : {}),
      };
    const search = query?.search?.trim();
    const matchingActions = search
      ? Object.entries(NOTIFICATION_TITLES)
          .filter(([action, title]) =>
            (action + ' ' + title).toLocaleLowerCase('fr').includes(search.toLocaleLowerCase('fr')),
          )
          .map(([action]) => action)
      : [];
    const filtered: Prisma.AuditLogWhereInput = {
      AND: [
        where,
        ...(query?.action ? [{ action: query.action }] : []),
        ...(query?.storeId
          ? [
              {
                OR: [
                  { storeId: query.storeId },
                  {
                    entityType: 'StockTransfer',
                    action: { in: Object.keys(TRANSFER_EVENTS) },
                    payload: { path: ['destinationId'], equals: query.storeId },
                  },
                ],
              },
            ]
          : []),
        ...(query?.read === undefined
          ? []
          : [
              {
                notificationReads: query.read ? { some: { userId: actorId } } : { none: { userId: actorId } },
              },
            ]),
        ...(search
          ? [
              {
                OR: [
                  { action: { in: matchingActions } },
                  { entityId: { contains: search, mode: 'insensitive' as const } },
                ],
              },
            ]
          : []),
      ],
    };
    const [rows, unread, total] = await Promise.all([
      this.prisma.auditLog.findMany({
        where: filtered,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: limit,
        skip: (page - 1) * limit,
        select: {
          id: true,
          action: true,
          entityType: true,
          entityId: true,
          storeId: true,
          createdAt: true,
          payload: true,
          notificationReads: { where: { userId: actorId }, select: { auditId: true } },
        },
      }),
      this.prisma.auditLog.count({
        where: { AND: [where, { notificationReads: { none: { userId: actorId } } }] },
      }),
      this.prisma.auditLog.count({ where: filtered }),
    ]);
    const stockActions = new Set(['LOW_STOCK', 'OUT_OF_STOCK', 'STOCK_REPLENISHED']);
    const stockIdsNeedingContext = rows
      .filter((row) => {
        if (row.entityType !== 'StoreStock' || !stockActions.has(row.action)) return false;
        const payload = row.payload;
        return (
          !payload ||
          typeof payload !== 'object' ||
          Array.isArray(payload) ||
          typeof payload['productName'] !== 'string' ||
          typeof payload['storeName'] !== 'string' ||
          typeof payload['available'] !== 'string' ||
          typeof payload['unit'] !== 'string' ||
          (typeof payload['threshold'] !== 'number' && typeof payload['threshold'] !== 'string')
        );
      })
      .map((row) => row.entityId)
      .filter((id) => /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(id));
    const stockContext = stockIdsNeedingContext.length
      ? await this.prisma.storeStock.findMany({
          where: { id: { in: stockIdsNeedingContext } },
          select: {
            id: true,
            quantity: true,
            reserved: true,
            store: { select: { name: true } },
            product: { select: { name: true, unit: true } },
          },
        })
      : [];
    const stockById = new Map(stockContext.map((stock) => [stock.id, stock]));
    return {
      enabled: true,
      unread,
      ...(query ? { pagination: { page, limit, total, pages: Math.ceil(total / limit) } } : {}),
      items: rows.map((row) => ({
        id: row.id,
        action: row.action,
        title: notificationTitle(
          row.action,
          (() => {
            const stock = stockById.get(row.entityId);
            if (!stock || !stockActions.has(row.action)) return row.payload;
            const payload =
              row.payload && typeof row.payload === 'object' && !Array.isArray(row.payload)
                ? row.payload
                : {};
            return {
              ...payload,
              productName: payload['productName'] ?? stock.product.name,
              storeName: payload['storeName'] ?? stock.store.name,
              available: payload['available'] ?? stock.quantity.sub(stock.reserved).toString(),
              unit: payload['unit'] ?? stock.product.unit,
              threshold: payload['threshold'] ?? settings?.lowStockThreshold ?? 5,
            };
          })(),
        ),
        entityType: row.entityType,
        entityId: row.entityId,
        storeId: row.storeId,
        orderId: orderIdOf(row),
        createdAt: row.createdAt,
        read: row.notificationReads.length > 0,
      })),
    };
  }

  mark(actorId: string, id?: string): Promise<number> {
    return retryWriteConflict(() =>
      this.prisma.$transaction(
        async (tx) => {
          const scope = await this.scope(tx, actorId);
          if (id && !(await tx.auditLog.findFirst({ where: { AND: [scope, { id }] }, select: { id: true } })))
            throw new NotFoundException('Notification introuvable.');
          let marked = 0;
          for (;;) {
            const rows = await tx.auditLog.findMany({
              where: {
                AND: [scope, ...(id ? [{ id }] : []), { notificationReads: { none: { userId: actorId } } }],
              },
              select: { id: true },
              take: 1000,
              orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            });
            if (!rows.length) return marked;
            const result = await tx.notificationRead.createMany({
              data: rows.map((row) => ({ userId: actorId, auditId: row.id })),
              skipDuplicates: true,
            });
            if (result.count === 0) throw new Error('Impossible de marquer les notifications.');
            marked += result.count;
            if (rows.length < 1000 || id) return marked;
          }
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 30000 },
      ),
    );
  }
}
