import { retryWriteConflict } from '../../../infrastructure/prisma/retry-write-conflict';
import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, MovementType } from '@prisma/client';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { pageBounds, pageResult, type ListCriteria } from '../../../shared/pagination';
import { validWholeStockQuantity } from '../domain/stock-quantity';
import {
  InventoryRepository,
  StockAdjustment,
  StockBalance,
  StoreStockItem,
  StockMovementItem,
  StockSearch,
  StockSummary,
  StockAlertItem,
} from '../application/inventory.port';
import { ALL_STORE_ROLES } from '../../identity/domain/internal-permissions';
import { INSTALLATION_PRODUCT_ID } from '../../sales/domain/installation';
import { frenchQuantity, plural } from '../../../shared/french-units';

@Injectable()
export class PrismaInventoryRepository implements InventoryRepository {
  constructor(private readonly prisma: PrismaService) {}
  async assignProductsToStore(storeId: string, productIds: string[], actorId: string) {
    return this.prisma.$transaction(
      async (tx) => {
        await this.authorizeStore(tx, storeId, actorId);
        const products = await tx.product.findMany({
          where: { id: { in: productIds, not: INSTALLATION_PRODUCT_ID }, active: true },
          select: { id: true },
        });
        if (products.length !== productIds.length)
          throw new NotFoundException('Un ou plusieurs produits sont introuvables ou inactifs.');

        const result = await tx.storeStock.createMany({
          data: productIds.map((productId) => ({ storeId, productId, updatedAt: new Date() })),
          skipDuplicates: true,
        });
        const alreadyAssignedCount = productIds.length - result.count;
        if (result.count > 0) {
          await tx.auditLog.create({
            data: {
              actorId,
              storeId,
              action: 'STOCK_PRODUCTS_ASSIGNED',
              entityType: 'StoreStock',
              entityId: storeId,
              payload: { productIds, assignedCount: result.count, alreadyAssignedCount },
            },
          });
        }
        return { storeId, assignedCount: result.count, alreadyAssignedCount };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, maxWait: 10000, timeout: 30000 },
    );
  }
  private async authorize(tx: Prisma.TransactionClient, storeId: string, productId: string, actorId: string) {
    const [store, product, user, access] = await Promise.all([
      tx.store.findUnique({ where: { id: storeId }, select: { status: true } }),
      tx.product.findUnique({ where: { id: productId }, select: { active: true } }),
      tx.user.findUnique({
        where: { id: actorId },
        select: { status: true, roles: { where: { role: { code: 'ADMIN' } }, select: { roleId: true } } },
      }),
      tx.userStoreAccess.findFirst({ where: { storeId, userId: actorId } }),
    ]);
    if (!user || user.status !== 'ACTIVE' || (!access && user.roles.length === 0))
      throw new ForbiddenException('Accès à ce magasin non autorisé.');
    if (!store || !product) throw new NotFoundException('Magasin ou produit introuvable.');
    if (store.status !== 'ACTIVE' || !product.active)
      throw new ConflictException('Magasin ou produit inactif.');
  }
  private format(
    storeId: string,
    productId: string,
    quantity: Prisma.Decimal,
    reserved: Prisma.Decimal,
  ): StockBalance {
    return {
      storeId,
      productId,
      quantity: quantity.toFixed(3),
      reserved: reserved.toFixed(3),
      available: quantity.minus(reserved).toFixed(3),
    };
  }
  private async authorizeStore(
    tx: Prisma.TransactionClient | PrismaService,
    storeId: string,
    actorId: string,
  ) {
    const [store, user, access] = await Promise.all([
      tx.store.findUnique({ where: { id: storeId }, select: { status: true } }),
      tx.user.findUnique({
        where: { id: actorId },
        select: {
          status: true,
          roles: { where: { role: { code: { in: [...ALL_STORE_ROLES] } } }, select: { roleId: true } },
        },
      }),
      tx.userStoreAccess.findFirst({ where: { storeId, userId: actorId } }),
    ]);
    if (!user || user.status !== 'ACTIVE' || (!access && user.roles.length === 0)) {
      throw new ForbiddenException('Accès à ce magasin non autorisé.');
    }
    if (!store) throw new NotFoundException('Magasin introuvable.');
    if (store.status !== 'ACTIVE') throw new ConflictException('Magasin inactif.');
  }

  async movements(storeId: string, actorId: string, query: ListCriteria) {
    const { page, limit, skip } = pageBounds(query);
    return this.prisma.$transaction(
      async (tx) => {
        await this.authorizeStore(tx, storeId, actorId);
        const search = query.search?.trim();
        const where: Prisma.StockMovementWhereInput = {
          storeId,
          ...(search
            ? {
                OR: [
                  { product: { name: { contains: search, mode: 'insensitive' } } },
                  { product: { sku: { contains: search, mode: 'insensitive' } } },
                ],
              }
            : {}),
        };
        const [total, rows] = await Promise.all([
          tx.stockMovement.count({ where }),
          tx.stockMovement.findMany({
            where,
            skip,
            take: limit,
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            select: {
              id: true,
              storeId: true,
              productId: true,
              type: true,
              quantity: true,
              referenceType: true,
              reason: true,
              createdAt: true,
              product: { select: { name: true, sku: true, unit: true } },
            },
          }),
        ]);
        const items: StockMovementItem[] = rows.map(({ product, quantity, ...row }) => ({
          ...row,
          ...product,
          quantity: quantity.toFixed(3),
        }));
        return pageResult(items, total, page, limit);
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  async searchStock(storeId: string, actorId: string, query: StockSearch) {
    const { page, limit, skip } = pageBounds(query);
    return this.prisma.$transaction(
      async (tx) => {
        await this.authorizeStore(tx, storeId, actorId);
        const search = query.search?.trim();
        const where: Prisma.StoreStockWhereInput = {
          storeId,
          product: {
            active: true,
            ...(search
              ? {
                  OR: [
                    { name: { contains: search, mode: 'insensitive' } },
                    { sku: { contains: search, mode: 'insensitive' } },
                  ],
                }
              : {}),
          },
          ...(query.availability === 'AVAILABLE' ? { quantity: { gt: tx.storeStock.fields.reserved } } : {}),
          ...(query.availability === 'EMPTY' ? { quantity: { lte: tx.storeStock.fields.reserved } } : {}),
          ...(query.availability === 'RESERVED' ? { reserved: { gt: 0 } } : {}),
        };
        const [total, stocks] = await Promise.all([
          tx.storeStock.count({ where }),
          tx.storeStock.findMany({
            where,
            skip,
            take: limit,
            orderBy: [{ product: { name: 'asc' } }, { productId: 'asc' }],
            select: {
              productId: true,
              quantity: true,
              reserved: true,
              product: { select: { sku: true, name: true, unit: true } },
            },
          }),
        ]);
        return pageResult(
          stocks.map((stock) => ({
            ...this.format(storeId, stock.productId, stock.quantity, stock.reserved),
            ...stock.product,
          })),
          total,
          page,
          limit,
        );
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  async listStoreStock(storeId: string, actorId: string): Promise<StoreStockItem[]> {
    return this.prisma.$transaction(
      async (tx) => {
        await this.authorizeStore(tx, storeId, actorId);
        const stocks = await tx.storeStock.findMany({
          where: { storeId, product: { active: true } },
          select: {
            productId: true,
            quantity: true,
            reserved: true,
            product: { select: { sku: true, name: true, unit: true } },
          },
          orderBy: { product: { name: 'asc' } },
        });
        return stocks.map((stock) => ({
          ...this.format(storeId, stock.productId, stock.quantity, stock.reserved),
          sku: stock.product.sku,
          name: stock.product.name,
          unit: stock.product.unit,
        }));
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }
  async stockSummary(storeId: string, actorId: string): Promise<StockSummary> {
    return this.prisma.$transaction(
      async (tx) => {
        await this.authorizeStore(tx, storeId, actorId);
        const rows = await tx.$queryRaw<
          Array<{
            products: number;
            reservedProducts: number;
            outOfStock: number;
            totalQuantity: Prisma.Decimal;
            totalReserved: Prisma.Decimal;
          }>
        >(Prisma.sql`
          SELECT
            COUNT(*)::int AS "products",
            COUNT(*) FILTER (WHERE stock."reserved" > 0)::int AS "reservedProducts",
            COUNT(*) FILTER (WHERE stock."quantity" <= stock."reserved")::int AS "outOfStock",
            COALESCE(SUM(stock."quantity"), 0)::numeric AS "totalQuantity",
            COALESCE(SUM(stock."reserved"), 0)::numeric AS "totalReserved"
          FROM "StoreStock" AS stock
          INNER JOIN "Product" AS product ON product."id" = stock."productId"
          WHERE stock."storeId" = CAST(${storeId} AS uuid)
            AND product."active" = TRUE
        `);
        const summary = rows[0];
        if (!summary) throw new Error('Agrégat du stock indisponible.');
        const quantity = summary.totalQuantity;
        const reserved = summary.totalReserved;
        return {
          storeId,
          products: summary.products,
          reservedProducts: summary.reservedProducts,
          outOfStock: summary.outOfStock,
          totalQuantity: quantity.toFixed(3),
          totalReserved: reserved.toFixed(3),
          totalAvailable: quantity.minus(reserved).toFixed(3),
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }
  async stockAlerts(storeId: string, actorId: string, threshold: string, query: ListCriteria) {
    const { page, limit, skip } = pageBounds(query);
    await this.authorizeStore(this.prisma, storeId, actorId);
    const eligible = Prisma.sql`
      FROM "StoreStock" AS stock
      INNER JOIN "Product" AS product ON product."id" = stock."productId"
      WHERE stock."storeId" = CAST(${storeId} AS uuid)
        AND product."active" = TRUE
        AND stock."quantity" - stock."reserved" <= CAST(${threshold} AS numeric)
    `;
    const [summaryRows, rows] = await Promise.all([
      this.prisma.$queryRaw<Array<{ total: number; criticalCount: number }>>(Prisma.sql`
        SELECT
          COUNT(*)::int AS "total",
          COUNT(*) FILTER (WHERE stock."quantity" - stock."reserved" <= 0)::int AS "criticalCount"
        ${eligible}
      `),
      this.prisma.$queryRaw<
        Array<Omit<StockAlertItem, 'storeId'> & { available: Prisma.Decimal }>
      >(Prisma.sql`
        SELECT
          stock."productId" AS "productId",
          product."sku" AS "sku",
          product."name" AS "name",
          product."unit" AS "unit",
          stock."quantity" - stock."reserved" AS "available"
        ${eligible}
        ORDER BY product."name" ASC, stock."productId" ASC
        LIMIT ${limit} OFFSET ${skip}
      `),
    ]);
    const summary = summaryRows[0];
    if (!summary) throw new Error('Agrégat des alertes de stock indisponible.');
    const result = pageResult(
      rows.map((row): StockAlertItem => ({
        ...row,
        storeId,
        available: row.available.toFixed(3),
      })),
      summary.total,
      page,
      limit,
    );
    return { ...result, criticalCount: summary.criticalCount };
  }
  async getBalance(storeId: string, productId: string, actorId: string): Promise<StockBalance> {
    return this.prisma.$transaction(
      async (tx) => {
        await this.authorize(tx, storeId, productId, actorId);
        const stock = await tx.storeStock.findUnique({
          where: { storeId_productId: { storeId, productId } },
        });
        return this.format(
          storeId,
          productId,
          stock?.quantity ?? new Prisma.Decimal(0),
          stock?.reserved ?? new Prisma.Decimal(0),
        );
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }
  async adjust(command: StockAdjustment): Promise<StockBalance> {
    const { storeId, productId, actorId, operationKey } = command;
    if (!validWholeStockQuantity(command.quantity) || !['IN', 'OUT'].includes(command.direction))
      throw new ConflictException('La quantité doit être un entier positif et la direction valide.');
    const amount = new Prisma.Decimal(command.quantity);
    if (amount.lte(0)) throw new ConflictException('Quantité d’ajustement strictement positive requise.');
    if (typeof command.reason !== 'string' || command.reason.trim().length < 5 || command.reason.length > 500)
      throw new ConflictException('Justification d’ajustement invalide.');
    const signed = command.direction === 'IN' ? amount : amount.negated();
    try {
      return await retryWriteConflict(() =>
        this.prisma.$transaction(
          async (tx) => {
            await this.authorize(tx, storeId, productId, actorId);
            const prior = await tx.stockMovement.findUnique({ where: { operationKey } });
            if (prior) {
              if (
                prior.referenceType !== 'MANUAL_ADJUSTMENT' ||
                prior.type !== MovementType.INVENTORY_ADJUSTMENT ||
                prior.actorId !== actorId ||
                prior.storeId !== storeId ||
                prior.productId !== productId ||
                !prior.quantity.equals(signed) ||
                prior.reason !== command.reason
              )
                throw new ConflictException('Clé d’opération déjà utilisée avec des paramètres différents.');
              const current = await tx.storeStock.findUnique({
                where: { storeId_productId: { storeId, productId } },
              });
              return this.format(
                storeId,
                productId,
                current?.quantity ?? new Prisma.Decimal(0),
                current?.reserved ?? new Prisma.Decimal(0),
              );
            }
            await tx.storeStock.upsert({
              where: { storeId_productId: { storeId, productId } },
              create: {
                storeId,
                productId,
                quantity: new Prisma.Decimal(0),
                reserved: new Prisma.Decimal(0),
              },
              update: {},
            });
            // Une vente en cours sur cet article passe d’abord ; la quantité lue ensuite est la bonne.
            await tx.$queryRaw`SELECT "storeId" FROM "StoreStock" WHERE "storeId" = ${storeId}::uuid AND "productId" = ${productId}::uuid FOR UPDATE`;
            const current =
              command.direction === 'OUT'
                ? await tx.storeStock.findUniqueOrThrow({
                    where: { storeId_productId: { storeId, productId } },
                  })
                : null;
            if (current && current.quantity.minus(current.reserved).lt(amount)) {
              const available = current.quantity.minus(current.reserved).toFixed(3);
              throw new ConflictException(
                `Stock disponible insuffisant : ${frenchQuantity(available)} ${plural(available, 'disponible')}.`,
              );
            }
            const changed = await tx.storeStock.updateMany({
              where: {
                storeId,
                productId,
                ...(current ? { quantity: current.quantity, reserved: current.reserved } : {}),
              },
              data: { quantity: { increment: signed } },
            });
            if (changed.count !== 1) {
              throw new ConflictException(
                'Le stock a changé simultanément : ajustement refusé, actualisez puis réessayez.',
              );
            }
            const movement = await tx.stockMovement.create({
              data: {
                storeId,
                productId,
                operationKey,
                quantity: signed,
                type: MovementType.INVENTORY_ADJUSTMENT,
                referenceType: 'MANUAL_ADJUSTMENT',
                referenceId: operationKey,
                actorId,
                reason: command.reason,
              },
            });
            const updated = await tx.storeStock.findUniqueOrThrow({
              where: { storeId_productId: { storeId, productId } },
            });
            await tx.auditLog.create({
              data: {
                actorId,
                storeId,
                action: 'STOCK_MANUAL_ADJUSTMENT',
                entityType: 'StockMovement',
                entityId: movement.id,
                payload: {
                  productId,
                  operationKey,
                  direction: command.direction,
                  quantity: amount.toFixed(3),
                  resultingQuantity: updated.quantity.toFixed(3),
                  resultingReserved: updated.reserved.toFixed(3),
                },
              },
            });
            return this.format(storeId, productId, updated.quantity, updated.reserved);
          },
          {
            isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
            // Stock movements trigger accounting-period locking in PostgreSQL. Allow
            // enough time for that lock and for remote database round trips to finish.
            maxWait: 10000,
            timeout: 30000,
          },
        ),
      );
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && ['P2002', 'P2034'].includes(error.code))
        throw new ConflictException(
          'Conflit concurrent ou opération déjà enregistrée. Réessayez avec la même clé.',
        );
      throw error;
    }
  }
}
