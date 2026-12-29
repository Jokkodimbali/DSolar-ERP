import { retryWriteConflict } from '../../../infrastructure/prisma/retry-write-conflict';
import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { MovementType, Prisma } from '@prisma/client';
import { pageBounds, pageResult, type ListCriteria } from '../../../shared/pagination';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { validWholeQuantity } from '../domain/stock-quantity';
import { CountLineInput, StockCountRepository } from '../application/stock-count.port';
import { loadCompanyDocumentBrand } from '../../../shared/company-document-brand';
import { ALL_STORE_ROLES } from '../../identity/domain/internal-permissions';

@Injectable()
export class PrismaStockCountRepository implements StockCountRepository {
  constructor(private readonly prisma: PrismaService) {}

  private async authorize(tx: Prisma.TransactionClient, storeId: string, actorId: string) {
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
      throw new ForbiddenException('Accès au magasin non autorisé.');
    }
    if (!store) throw new NotFoundException('Magasin introuvable.');
    if (store.status !== 'ACTIVE') throw new ConflictException('Magasin inactif.');
  }

  private async session(tx: Prisma.TransactionClient, id: string, actorId: string) {
    const session = await tx.inventorySession.findUnique({
      where: { id },
      include: { lines: { orderBy: { productId: 'asc' } } },
    });
    if (!session) throw new NotFoundException('Inventaire introuvable.');
    await this.authorize(tx, session.storeId, actorId);
    return session;
  }

  private async sessionHeader(tx: Prisma.TransactionClient, id: string, actorId: string) {
    const session = await tx.inventorySession.findUnique({
      where: { id },
      select: { id: true, storeId: true, status: true, startedAt: true, validatedAt: true },
    });
    if (!session) throw new NotFoundException('Inventaire introuvable.');
    await this.authorize(tx, session.storeId, actorId);
    return session;
  }

  private async execute<T>(
    operation: (tx: Prisma.TransactionClient) => Promise<T>,
    options: { maxWait?: number; timeout?: number } = {},
  ): Promise<T> {
    try {
      return await retryWriteConflict(() =>
        this.prisma.$transaction(operation, {
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
          maxWait: options.maxWait ?? 10000,
          timeout: options.timeout ?? 10000,
        }),
      );
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && ['P2002', 'P2034'].includes(error.code)) {
        throw new ConflictException('Inventaire modifié simultanément. Veuillez réessayer.');
      }
      throw error;
    }
  }

  start(storeId: string, actorId: string) {
    return this.execute(
      async (tx) => {
        await this.authorize(tx, storeId, actorId);
        const existing = await tx.inventorySession.findFirst({
          where: { storeId, status: 'DRAFT' },
          select: { id: true },
        });
        if (existing) throw new ConflictException('Un inventaire est déjà ouvert dans ce magasin.');
        const created = await tx.inventorySession.create({
          data: { storeId },
        });
        const lineCount = await tx.$executeRaw(Prisma.sql`
        WITH params AS (
          SELECT ${created.id}::uuid AS session_id, ${storeId}::uuid AS store_id,
            ${created.startedAt}::timestamp AS snapshot_at
        ), eligible_stock AS (
          SELECT stock."productId", stock.quantity, stock."physicalRevision"
          FROM "StoreStock" AS stock
          INNER JOIN "Product" AS product ON product.id = stock."productId"
          CROSS JOIN params
          WHERE stock."storeId" = params.store_id AND product.active = TRUE
        ), base_candidates AS (
          SELECT line."productId", period."endsAt" AS effective_at,
            (period."endsAt" + 1)::timestamp AS covered_through,
            line."closingQuantity" AS quantity, line."closingValue" AS value,
            CASE WHEN line."closingQuantity" > 0 AND line."closingValue" > 0
              THEN line."averageCost" END AS unit_cost,
            'PERIOD_CMP'::text AS source,
            valuation."createdAt" AS created_at, 2 AS priority
          FROM "LedgerStockPeriodValuationLine" AS line
          INNER JOIN "LedgerStockPeriodValuation" AS valuation ON valuation.id = line."valuationId"
          INNER JOIN "LedgerPeriod" AS period ON period.id = valuation."periodId"
          CROSS JOIN params
          WHERE valuation."createdAt" <= params.snapshot_at
            AND period."endsAt" <= params.snapshot_at::date
          UNION ALL
          SELECT line."productId", batch."effectiveAt" AS effective_at,
            (batch."effectiveAt" + 1)::timestamp AS covered_through,
            SUM(line.quantity) AS quantity, SUM(line."totalValue") AS value,
            CASE WHEN SUM(line.quantity) > 0 AND SUM(line."totalValue") > 0
              THEN ROUND(SUM(line."totalValue") / SUM(line.quantity), 6) END AS unit_cost,
            'OPENING_IMPORT'::text AS source, batch."createdAt" AS created_at, 1 AS priority
          FROM "StockOpeningValuationLine" AS line
          INNER JOIN "StockOpeningValuationBatch" AS batch ON batch.id = line."batchId"
          CROSS JOIN params
          WHERE batch."createdAt" <= params.snapshot_at
            AND batch."effectiveAt" <= params.snapshot_at::date
          GROUP BY line."productId", batch."effectiveAt", batch."createdAt"
        ), latest_base AS (
          SELECT DISTINCT ON ("productId") "productId", effective_at, covered_through,
            quantity, value, unit_cost, source
          FROM base_candidates
          ORDER BY "productId", effective_at DESC, priority DESC, created_at DESC
        ), purchase_totals AS (
          SELECT receipt_line."productId", SUM(receipt_line.quantity) AS quantity,
            SUM(ROUND(receipt_line.quantity * receipt_line."unitCost", 2)) AS value
          FROM eligible_stock AS stock
          INNER JOIN "GoodsReceiptLine" AS receipt_line ON receipt_line."productId" = stock."productId"
          INNER JOIN "GoodsReceipt" AS receipt ON receipt.id = receipt_line."receiptId"
          CROSS JOIN params
          LEFT JOIN latest_base AS base ON base."productId" = stock."productId"
          WHERE receipt.status = 'CONFIRMED' AND receipt."receivedAt" >= COALESCE(base.covered_through, '-infinity'::timestamp)
            AND receipt."receivedAt" < params.snapshot_at
          GROUP BY receipt_line."productId"
        ), return_totals AS (
          SELECT receipt_line."productId", SUM(return_line.quantity) AS quantity,
            SUM(return_line.total) AS value
          FROM eligible_stock AS stock
          INNER JOIN "GoodsReceiptLine" AS receipt_line ON receipt_line."productId" = stock."productId"
          INNER JOIN "SupplierReturnLine" AS return_line ON return_line."receiptLineId" = receipt_line.id
          INNER JOIN "SupplierReturn" AS supplier_return ON supplier_return.id = return_line."returnId"
          CROSS JOIN params
          LEFT JOIN latest_base AS base ON base."productId" = stock."productId"
          WHERE supplier_return.status = 'CONFIRMED'
            AND supplier_return."confirmedAt" >= COALESCE(base.covered_through, '-infinity'::timestamp)
            AND supplier_return."confirmedAt" < params.snapshot_at
          GROUP BY receipt_line."productId"
        ), calculated_cost AS (
          SELECT stock."productId",
            CASE
              WHEN COALESCE(purchase.quantity, 0) = 0 AND COALESCE(returns.quantity, 0) = 0
                THEN base.unit_cost
              WHEN (COALESCE(base.quantity, 0) > 0 AND COALESCE(base.value, 0) = 0)
                OR (COALESCE(base.quantity, 0) = 0 AND COALESCE(base.value, 0) > 0)
                THEN NULL
              WHEN COALESCE(base.quantity, 0) + COALESCE(purchase.quantity, 0) - COALESCE(returns.quantity, 0) > 0
                AND COALESCE(base.value, 0) + COALESCE(purchase.value, 0) - COALESCE(returns.value, 0) > 0
                THEN ROUND((COALESCE(base.value, 0) + COALESCE(purchase.value, 0) - COALESCE(returns.value, 0)) /
                  (COALESCE(base.quantity, 0) + COALESCE(purchase.quantity, 0) - COALESCE(returns.quantity, 0)), 6)
            END AS "unitCost",
            CASE
              WHEN COALESCE(purchase.quantity, 0) = 0 AND COALESCE(returns.quantity, 0) = 0
                AND base.unit_cost IS NOT NULL THEN base.source
              WHEN (COALESCE(purchase.quantity, 0) > 0 OR COALESCE(returns.quantity, 0) > 0)
                AND NOT ((COALESCE(base.quantity, 0) > 0 AND COALESCE(base.value, 0) = 0)
                  OR (COALESCE(base.quantity, 0) = 0 AND COALESCE(base.value, 0) > 0))
                AND COALESCE(base.quantity, 0) + COALESCE(purchase.quantity, 0) - COALESCE(returns.quantity, 0) > 0
                AND COALESCE(base.value, 0) + COALESCE(purchase.value, 0) - COALESCE(returns.value, 0) > 0
                THEN 'CURRENT_CMP'
            END AS "costSource",
            CASE
              WHEN COALESCE(purchase.quantity, 0) = 0 AND COALESCE(returns.quantity, 0) = 0
                AND base.unit_cost IS NOT NULL THEN base.effective_at
              WHEN (COALESCE(purchase.quantity, 0) > 0 OR COALESCE(returns.quantity, 0) > 0)
                AND NOT ((COALESCE(base.quantity, 0) > 0 AND COALESCE(base.value, 0) = 0)
                  OR (COALESCE(base.quantity, 0) = 0 AND COALESCE(base.value, 0) > 0))
                AND COALESCE(base.quantity, 0) + COALESCE(purchase.quantity, 0) - COALESCE(returns.quantity, 0) > 0
                AND COALESCE(base.value, 0) + COALESCE(purchase.value, 0) - COALESCE(returns.value, 0) > 0
                THEN params.snapshot_at::date
            END AS "costEffectiveAt"
          FROM eligible_stock AS stock
          CROSS JOIN params
          LEFT JOIN latest_base AS base ON base."productId" = stock."productId"
          LEFT JOIN purchase_totals AS purchase ON purchase."productId" = stock."productId"
          LEFT JOIN return_totals AS returns ON returns."productId" = stock."productId"
        )
        INSERT INTO "InventoryLine" (
          id, "sessionId", "productId", expected, "expectedStockRevision",
          "unitCost", "costSource", "costEffectiveAt"
        )
        SELECT gen_random_uuid(), params.session_id, stock."productId", stock.quantity,
          stock."physicalRevision", cost."unitCost", cost."costSource"::"InventoryCostSource",
          cost."costEffectiveAt"
        FROM params
        INNER JOIN eligible_stock AS stock ON TRUE
        LEFT JOIN calculated_cost AS cost ON cost."productId" = stock."productId"
      `);
        if (lineCount === 0) throw new ConflictException('Aucun stock à inventorier dans ce magasin.');
        await tx.auditLog.create({
          data: {
            actorId,
            action: 'INVENTORY_STARTED',
            entityType: 'InventorySession',
            entityId: created.id,
            storeId,
            payload: { lineCount },
          },
        });
        return created;
      },
      { maxWait: 10000, timeout: 30000 },
    );
  }

  list(storeId: string, actorId: string, query: ListCriteria) {
    const { page, limit, skip } = pageBounds(query);
    return this.execute(async (tx) => {
      await this.authorize(tx, storeId, actorId);
      const search = query.search?.trim();
      const where: Prisma.InventorySessionWhereInput = {
        storeId,
        ...(search ? { status: { contains: search, mode: 'insensitive' } } : {}),
      };
      const [total, items] = await Promise.all([
        tx.inventorySession.count({ where }),
        tx.inventorySession.findMany({
          where,
          skip,
          take: limit,
          orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
          select: { id: true, storeId: true, status: true, startedAt: true, validatedAt: true },
        }),
      ]);
      return pageResult(items, total, page, limit);
    });
  }

  get(id: string, actorId: string, query: ListCriteria = {}) {
    const { page, limit, skip } = pageBounds(query);
    return this.execute(async (tx) => {
      const session = await this.sessionHeader(tx, id, actorId);
      const where: Prisma.InventoryLineWhereInput = { sessionId: id };
      const [total, countedLines, items, valuationRows] = await Promise.all([
        tx.inventoryLine.count({ where }),
        tx.inventoryLine.count({ where: { ...where, counted: { not: null } } }),
        tx.inventoryLine.findMany({
          where,
          skip,
          take: limit,
          orderBy: { productId: 'asc' },
          include: { product: { select: { name: true, sku: true, unit: true } } },
        }),
        tx.$queryRaw<{ expectedValue: string; countedValue: string; unpricedLines: number }[]>(Prisma.sql`
          SELECT
            COALESCE(SUM(ROUND(line.expected * line."unitCost", 2)), 0)::text AS "expectedValue",
            COALESCE(SUM(CASE WHEN line.counted IS NOT NULL
              THEN ROUND(line.counted * line."unitCost", 2) ELSE 0 END), 0)::text AS "countedValue",
            COUNT(*) FILTER (WHERE line."unitCost" IS NULL)::integer AS "unpricedLines"
          FROM "InventoryLine" AS line
          WHERE line."sessionId" = ${id}::uuid
        `),
      ]);
      const lines = items.map((line) => ({
        ...line,
        expectedValue: line.unitCost
          ? line.expected.mul(line.unitCost).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP).toFixed(2)
          : null,
        countedValue:
          line.counted !== null && line.unitCost
            ? line.counted.mul(line.unitCost).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP).toFixed(2)
            : null,
      }));
      return {
        ...session,
        totalLines: total,
        countedLines,
        valuation: valuationRows[0] ?? { expectedValue: '0', countedValue: '0', unpricedLines: 0 },
        lines,
        pagination: { page, limit, total, pages: Math.ceil(total / limit) },
      };
    });
  }

  exportData(id: string, actorId: string) {
    return this.execute(
      async (tx) => {
        const session = await this.sessionHeader(tx, id, actorId);
        const [store, items, company] = await Promise.all([
          tx.store.findUnique({ where: { id: session.storeId }, select: { name: true } }),
          tx.inventoryLine.findMany({
            where: { sessionId: id },
            orderBy: { productId: 'asc' },
            include: { product: { select: { name: true, sku: true, unit: true } } },
          }),
          loadCompanyDocumentBrand(tx),
        ]);
        if (!store) throw new NotFoundException('Magasin introuvable.');

        const zero = new Prisma.Decimal(0);
        let expectedValueTotal = zero;
        let countedValueTotal = zero;
        let unpricedLines = 0;
        let countedLines = 0;
        const lines = items.map((line) => {
          const expectedValue = line.unitCost
            ? line.expected.mul(line.unitCost).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP)
            : null;
          const countedValue =
            line.counted !== null && line.unitCost
              ? line.counted.mul(line.unitCost).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP)
              : null;
          if (expectedValue) expectedValueTotal = expectedValueTotal.add(expectedValue);
          if (countedValue) countedValueTotal = countedValueTotal.add(countedValue);
          if (!line.unitCost) unpricedLines++;
          if (line.counted !== null) countedLines++;
          return {
            productId: line.productId,
            sku: line.product.sku,
            name: line.product.name,
            unit: line.product.unit,
            expected: line.expected.toFixed(3),
            counted: line.counted?.toFixed(3) ?? null,
            difference: line.counted?.sub(line.expected).toFixed(3) ?? null,
            unitCost: line.unitCost?.toFixed(6) ?? null,
            costSource: line.costSource,
            costEffectiveAt: line.costEffectiveAt,
            expectedValue: expectedValue?.toFixed(2) ?? null,
            countedValue: countedValue?.toFixed(2) ?? null,
            reason: line.reason,
          };
        });

        return {
          session: {
            id: session.id,
            storeName: store.name,
            status: session.status,
            startedAt: session.startedAt,
            validatedAt: session.validatedAt,
          },
          company,
          totals: {
            totalLines: lines.length,
            countedLines,
            expectedValue: expectedValueTotal.toFixed(2),
            countedValue: countedValueTotal.toFixed(2),
            unpricedLines,
          },
          lines,
        };
      },
      { maxWait: 10000, timeout: 30000 },
    );
  }

  record(id: string, actorId: string, lines: CountLineInput[]) {
    return this.execute(async (tx) => {
      const session = await this.sessionHeader(tx, id, actorId);
      if (session.status !== 'DRAFT') {
        throw new ConflictException('Cet inventaire est déjà validé.');
      }
      if (!lines.length || lines.length > 100)
        throw new ConflictException('Entre 1 et 100 lignes de comptage sont requises.');
      const productIds = lines.map((line) => line.productId);
      if (new Set(productIds).size !== productIds.length) {
        throw new ConflictException('Un produit ne peut être compté plusieurs fois.');
      }
      const storedLines = await tx.inventoryLine.findMany({
        where: { sessionId: id, productId: { in: productIds } },
        select: { productId: true, counted: true, reason: true },
      });
      const products = new Map(storedLines.map((line) => [line.productId, line]));
      const changes = lines.map((line) => {
        const previous = products.get(line.productId);
        if (!previous) throw new NotFoundException('Produit absent de la session d’inventaire.');
        if (!validWholeQuantity(line.counted, true))
          throw new ConflictException('La quantité comptée doit être un nombre entier.');
        if (line.reason !== undefined && (typeof line.reason !== 'string' || line.reason.length > 500))
          throw new ConflictException('Justification invalide.');
        return {
          productId: line.productId,
          previous: previous.counted?.toFixed(3) ?? null,
          previousReason: previous.reason ?? null,
          counted: new Prisma.Decimal(line.counted),
          reason: line.reason?.trim() || null,
        };
      });
      for (const line of changes) {
        await tx.inventoryLine.update({
          where: { sessionId_productId: { sessionId: id, productId: line.productId } },
          data: { counted: line.counted, reason: line.reason },
        });
      }
      await tx.auditLog.create({
        data: {
          actorId,
          action: 'INVENTORY_COUNT_RECORDED',
          entityType: 'InventorySession',
          entityId: id,
          storeId: session.storeId,
          payload: {
            lines: changes.map((line) => ({
              productId: line.productId,
              previous: line.previous,
              previousReason: line.previousReason,
              counted: line.counted.toFixed(3),
              reason: line.reason,
            })),
          },
        },
      });
      return tx.inventorySession.findUniqueOrThrow({
        where: { id },
        select: { id: true, storeId: true, status: true, startedAt: true, validatedAt: true },
      });
    });
  }

  cancel(id: string, actorId: string) {
    return this.execute(async (tx) => {
      const session = await this.sessionHeader(tx, id, actorId);
      if (session.status !== 'DRAFT') {
        throw new ConflictException('Seul un inventaire ouvert peut être annulé.');
      }
      const updated = await tx.inventorySession.updateMany({
        where: { id, status: 'DRAFT' },
        data: { status: 'CANCELLED' },
      });
      if (updated.count !== 1) {
        throw new ConflictException('Inventaire modifié simultanément.');
      }
      await tx.auditLog.create({
        data: {
          actorId,
          action: 'INVENTORY_CANCELLED',
          entityType: 'InventorySession',
          entityId: id,
          storeId: session.storeId,
        },
      });
      return tx.inventorySession.findUniqueOrThrow({
        where: { id },
        select: { id: true, storeId: true, status: true, startedAt: true, validatedAt: true },
      });
    });
  }

  validate(id: string, actorId: string) {
    return this.execute(
      async (tx) => {
        const session = await this.session(tx, id, actorId);
        if (session.status !== 'DRAFT') throw new ConflictException('Inventaire déjà validé.');
        if (!session.lines.length || session.lines.some((line) => line.counted === null)) {
          throw new ConflictException('Toutes les lignes doivent être comptées avant validation.');
        }
        const currentProducts = await tx.storeStock.findMany({
          where: { storeId: session.storeId, product: { active: true } },
          select: { productId: true, quantity: true, reserved: true, physicalRevision: true },
        });
        const stockByProduct = new Map(currentProducts.map((stock) => [stock.productId, stock]));
        const expectedProducts = new Set(session.lines.map((line) => line.productId));
        if (
          currentProducts.length !== expectedProducts.size ||
          currentProducts.some((stock) => !expectedProducts.has(stock.productId))
        ) {
          throw new ConflictException('Le périmètre du stock a changé : ouvrez un nouvel inventaire.');
        }
        const adjustments: {
          productId: string;
          difference: Prisma.Decimal;
          reason: string;
        }[] = [];
        for (const line of session.lines) {
          const stock = stockByProduct.get(line.productId);
          if (
            !stock ||
            line.expectedStockRevision === null ||
            stock.physicalRevision !== line.expectedStockRevision ||
            !stock.quantity.equals(line.expected)
          ) {
            throw new ConflictException(
              'Stock modifié depuis le début de l’inventaire : recommencez le comptage.',
            );
          }
          const counted = line.counted!;
          if (!counted.isFinite() || !validWholeQuantity(counted.toFixed(), true)) {
            throw new ConflictException('Quantité inventoriée invalide.');
          }
          if (counted.lessThan(stock.reserved)) {
            throw new ConflictException('Le stock compté ne peut pas être inférieur au stock réservé.');
          }
          const difference = counted.minus(stock.quantity);
          if (!difference.isZero()) {
            adjustments.push({
              productId: line.productId,
              difference,
              reason: line.reason?.trim() || 'Écart de comptage physique',
            });
          }
        }
        if (adjustments.length) {
          const updatedCount = await tx.$executeRaw(Prisma.sql`
          UPDATE "StoreStock" AS stock
          SET quantity = line.counted
          FROM "InventoryLine" AS line
          WHERE line."sessionId" = ${id}::uuid
            AND line."productId" = stock."productId"
            AND stock."storeId" = ${session.storeId}::uuid
            AND line.counted IS NOT NULL
            AND line.counted IS DISTINCT FROM line.expected
            AND stock.quantity = line.expected
            AND stock."physicalRevision" = line."expectedStockRevision"
            AND stock.reserved <= line.counted
        `);
          if (updatedCount !== adjustments.length)
            throw new ConflictException('Conflit concurrent sur le stock.');
          await tx.stockMovement.createMany({
            data: adjustments.map((line) => ({
              storeId: session.storeId,
              productId: line.productId,
              type: MovementType.INVENTORY_ADJUSTMENT,
              quantity: line.difference,
              referenceType: 'INVENTORY_SESSION',
              referenceId: id,
              operationKey: `inventory:${id}:${line.productId}`,
              actorId,
              reason: line.reason,
            })),
          });
        }
        const updated = await tx.inventorySession.updateMany({
          where: { id, status: 'DRAFT' },
          data: { status: 'VALIDATED', validatedAt: new Date() },
        });
        if (updated.count !== 1) throw new ConflictException('Inventaire validé simultanément.');
        await tx.auditLog.create({
          data: {
            actorId,
            action: 'INVENTORY_VALIDATED',
            entityType: 'InventorySession',
            entityId: id,
            storeId: session.storeId,
            payload: {
              adjustedProducts: adjustments.length,
            },
          },
        });
        return tx.inventorySession.findUniqueOrThrow({
          where: { id },
          select: { id: true, storeId: true, status: true, startedAt: true, validatedAt: true },
        });
      },
      { maxWait: 10000, timeout: 30000 },
    );
  }
}
