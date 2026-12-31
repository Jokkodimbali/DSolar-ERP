import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { DocumentStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { ProformaInput, ProformasRepository, SiteProformaOrigin } from '../application/proformas.port';
import { salesPricing } from './sales-pricing';
import { inEntryOrder } from '../domain/line-order';
import { assertLineDiscounts, DiscountedLine } from '../domain/line-discounts';
import { assertCataloguePrices } from '../domain/catalogue-price';
import { newProformaReference } from '../domain/proforma-reference';
import { goodsLines, INSTALLATION_PRODUCT_ID, isInstallation } from '../domain/installation';
import { ALL_STORE_ROLES } from '../../identity/domain/internal-permissions';
import { assertProformaAsSeen } from './proforma-teamwork';
import { SALES_TRANSACTION } from './sales-transaction';
import { retryWriteConflict } from '../../../infrastructure/prisma/retry-write-conflict';
import {
  assertCommercialOwner,
  claimSiteOrderForValidation,
  commercialScope,
  isNotifiedSiteOrderCommercial,
  lockCustomer,
  siteOrderClaimedByOther,
} from './commercial-scope';

@Injectable()
export class PrismaProformasRepository implements ProformasRepository {
  constructor(private readonly prisma: PrismaService) {}
  private async assertAccess(tx: Prisma.TransactionClient, storeIds: string[], actorId: string) {
    const ids = [...new Set(storeIds)];
    if (!ids.length) throw new ForbiddenException('Devis sans magasin autorisé.');
    const accessible = new Set(await this.accessibleStores(tx, actorId));
    if (ids.some((id) => !accessible.has(id))) throw new ForbiddenException('Accès magasin refusé.');
  }

  /** Refuse tout prix unitaire inférieur au prix de vente catalogue en vigueur. */
  private async validateCataloguePrices(
    tx: Prisma.TransactionClient,
    lines: { productId: string; unitPrice: number | Prisma.Decimal }[],
  ): Promise<void> {
    const now = new Date();
    const products = await tx.product.findMany({
      where: { id: { in: [...new Set(lines.map((line) => line.productId))] } },
      select: {
        id: true,
        name: true,
        prices: {
          where: { validFrom: { lte: now }, OR: [{ validTo: null }, { validTo: { gt: now } }] },
          orderBy: { validFrom: 'desc' },
          take: 1,
          select: { salePrice: true },
        },
      },
    });
    try {
      assertCataloguePrices(
        lines.map((line) => ({
          productId: line.productId,
          unitPrice: new Prisma.Decimal(line.unitPrice).toFixed(),
        })),
        products.map((product) => ({
          id: product.id,
          name: product.name,
          salePrice: product.prices[0]?.salePrice.toFixed(2) ?? null,
        })),
      );
    } catch (error) {
      throw new ConflictException(error instanceof Error ? error.message : 'Prix unitaire invalide.');
    }
  }

  private validateTaxRates(
    lines: { productId: string; taxRate: number }[],
    products: {
      id: string;
      taxRegimeId: string | null;
      taxRegime: { rate: Prisma.Decimal; validFrom: Date | null; validTo: Date | null } | null;
    }[],
    companyDefaultTaxRate: Prisma.Decimal | null,
  ): void {
    const byId = new Map(products.map((product) => [product.id, product]));
    const now = new Date();
    for (const line of lines) {
      const product = byId.get(line.productId);
      const regime = product?.taxRegime;
      const productRegimeIsValid =
        regime && (!regime.validFrom || regime.validFrom <= now) && (!regime.validTo || regime.validTo > now);
      const expectedRate = product?.taxRegimeId
        ? productRegimeIsValid
          ? regime.rate
          : null
        : companyDefaultTaxRate;
      if (!expectedRate)
        throw new ConflictException(
          'Définissez un taux de TVA dans les paramètres de l’entreprise ou un régime valide sur le produit.',
        );
      if (!expectedRate.eq(String(line.taxRate)))
        throw new ConflictException(
          'Le taux transmis ne correspond plus au taux fiscal applicable. Rechargez le devis.',
        );
    }
  }

  private async accessibleStores(
    tx: Prisma.TransactionClient | PrismaService,
    actorId: string,
  ): Promise<string[]> {
    const seesAllStores = await tx.user.findFirst({
      where: {
        id: actorId,
        status: 'ACTIVE',
        roles: { some: { role: { code: { in: [...ALL_STORE_ROLES] } } } },
      },
      select: { id: true },
    });
    if (seesAllStores) {
      const stores = await tx.store.findMany({ where: { status: 'ACTIVE' }, select: { id: true } });
      return stores.map((store) => store.id);
    }
    const access = await tx.userStoreAccess.findMany({
      where: { userId: actorId, user: { status: 'ACTIVE' }, store: { status: 'ACTIVE' } },
      select: { storeId: true },
    });
    return access.map((item) => item.storeId);
  }

  private effectiveStatus<T extends { status: DocumentStatus; expiresAt: Date | null }>(
    item: T,
    now: Date,
  ): T {
    return item.status === DocumentStatus.ISSUED && item.expiresAt && item.expiresAt <= now
      ? { ...item, status: DocumentStatus.EXPIRED }
      : item;
  }

  /**
   * Lignes à enregistrer : les produits saisis, plus l'installation. Seul un administrateur
   * en fixe le montant ; sans montant transmis, celui déjà enregistré est conservé.
   * L'installation est facturée sans TVA.
   */
  private async pricedLines(
    tx: Prisma.TransactionClient,
    input: ProformaInput,
    actorId: string,
    currentAmount: Prisma.Decimal | null,
    currentLines: DiscountedLine[],
  ) {
    const discounted = input.lines.some((line) => Number(line.discount) > 0);
    const admin =
      (discounted || input.installation !== undefined) &&
      !!(await tx.user.findFirst({
        where: { id: actorId, status: 'ACTIVE', roles: { some: { role: { code: 'ADMIN' } } } },
        select: { id: true },
      }));
    if (input.installation !== undefined && !admin)
      throw new ForbiddenException('Seul l’administrateur saisit l’installation.');
    try {
      assertLineDiscounts(admin, input.lines, currentLines);
    } catch (error) {
      throw new ForbiddenException(error instanceof Error ? error.message : 'Remise invalide.');
    }
    const amount = input.installation !== undefined ? new Prisma.Decimal(input.installation) : currentAmount;
    const lines = [...input.lines];
    if (amount?.gt(0)) {
      lines.push({
        productId: INSTALLATION_PRODUCT_ID,
        storeId: input.lines[0].storeId,
        quantity: 1,
        unitPrice: amount.toNumber(),
        discount: 0,
        taxRate: 0,
      });
    }
    const pricing = salesPricing(lines);
    return {
      total: new Prisma.Decimal(pricing.totalTtc),
      installation: amount?.gt(0) ? amount.toFixed(2) : '0.00',
      lines: inEntryOrder(lines).map((line, index) => ({
        id: line.id,
        productId: line.productId,
        storeId: line.storeId,
        quantity: new Prisma.Decimal(line.quantity),
        unitPrice: new Prisma.Decimal(line.unitPrice),
        discount: new Prisma.Decimal(line.discount),
        taxRate: new Prisma.Decimal(line.taxRate),
        lineTotal: new Prisma.Decimal(pricing.lines[index].total),
      })),
    };
  }

  private assertGoodsOnly(input: ProformaInput): void {
    if (input.lines.some(isInstallation))
      throw new ConflictException('L’installation se saisit dans son propre champ, pas parmi les produits.');
  }

  async list(actorId: string) {
    const ids = await this.accessibleStores(this.prisma, actorId);
    const scope = await commercialScope(this.prisma, actorId);
    if (!ids.length) return [];
    const rows = await this.prisma.proforma.findMany({
      where: { ...scope, lines: { some: {}, every: { storeId: { in: ids } } } },
      include: { lines: { orderBy: { id: 'asc' } } },
      orderBy: { createdAt: 'desc' },
    });
    const now = new Date();
    return rows.map((item) => this.effectiveStatus(item, now));
  }

  async find(id: string, actorId: string) {
    const ids = await this.accessibleStores(this.prisma, actorId);
    const scope = await commercialScope(this.prisma, actorId);
    if (!ids.length) return null;
    const include = {
      lines: { orderBy: { id: 'asc' as const } },
      salesOrders: { select: { paymentStatus: true } },
    };
    let item = await this.prisma.proforma.findFirst({
      where: { id, ...scope, lines: { some: {}, every: { storeId: { in: ids } } } },
      include,
    });
    let sharedSiteOrderReadOnly = false;
    let sharedSiteOrderClaimedByOther = false;
    if (!item && scope.commercialId && (await isNotifiedSiteOrderCommercial(this.prisma, actorId, id))) {
      item = await this.prisma.proforma.findFirst({
        where: { id, lines: { some: {}, every: { storeId: { in: ids } } } },
        include,
      });
      sharedSiteOrderReadOnly = !!item && item.commercialId !== actorId;
    }
    if (item) sharedSiteOrderClaimedByOther = await siteOrderClaimedByOther(this.prisma, actorId, id);
    return item
      ? { ...this.effectiveStatus(item, new Date()), sharedSiteOrderReadOnly, sharedSiteOrderClaimedByOther }
      : null;
  }
  async create(input: ProformaInput, actorId: string, site?: SiteProformaOrigin) {
    this.assertGoodsOnly(input);
    try {
      return await retryWriteConflict(() =>
        this.prisma.$transaction(async (tx) => {
          if (site)
            await tx.idempotencyKey.create({
              data: { key: 'SITE_ORDER:' + site.siteOrderId, operation: 'SITE_ORDER_RECEIVE' },
            });
          const customer = await lockCustomer(tx, input.customerId);
          if (!customer) throw new NotFoundException('Client introuvable.');
          // Le devis est à celui qui le fait ; l’administrateur le fait pour le responsable du client.
          const seller = await commercialScope(tx, actorId);
          if (input.expiresAt && new Date(input.expiresAt).getTime() <= Date.now())
            throw new ConflictException('La date d’expiration doit être future.');
          const products = await tx.product.findMany({
            where: { id: { in: input.lines.map((line) => line.productId) }, active: true },
            select: {
              id: true,
              isSolarPlant: true,
              taxRegimeId: true,
              taxRegime: { select: { rate: true, validFrom: true, validTo: true } },
            },
          });
          if (products.length !== new Set(input.lines.map((line) => line.productId)).size)
            throw new ConflictException('Produit inexistant ou inactif.');
          const companySettings = await tx.companySettings.findFirst({
            orderBy: { revision: 'desc' },
            select: { defaultTaxRate: true },
          });
          this.validateTaxRates(input.lines, products, companySettings?.defaultTaxRate ?? null);
          await this.validateCataloguePrices(tx, input.lines);
          const stores = await tx.store.findMany({
            where: { id: { in: input.lines.map((line) => line.storeId) }, status: 'ACTIVE' },
            select: { id: true },
          });
          if (stores.length !== new Set(input.lines.map((line) => line.storeId)).size)
            throw new ConflictException('Magasin inexistant ou inactif.');
          await this.assertAccess(
            tx,
            input.lines.map((line) => line.storeId),
            actorId,
          );
          const { lines, total, installation } = await this.pricedLines(tx, input, actorId, null, []);
          const created = await tx.proforma.create({
            data: {
              number: input.number ?? newProformaReference(),
              customerId: input.customerId,
              commercialId: seller.commercialId ?? customer.commercialId,
              total,
              ...(site ? { deliveryAddress: site.deliveryAddress } : {}),
              ...(input.expiresAt ? { expiresAt: new Date(input.expiresAt) } : {}),
              lines: { create: lines },
            },
            include: { lines: { orderBy: { id: 'asc' } } },
          });
          const storeIds = [...new Set(lines.map((line) => line.storeId))];
          await tx.auditLog.create({
            data: {
              actorId,
              action: 'PROFORMA_CREATED',
              entityType: 'Proforma',
              entityId: created.id,
              ...(storeIds.length === 1 ? { storeId: storeIds[0] } : {}),
              payload: {
                storeIds,
                customerId: input.customerId,
                lineCount: lines.length,
                installation,
                discounts: lines
                  .filter((line) => line.discount.gt(0))
                  .map((line) => ({
                    productId: line.productId,
                    storeId: line.storeId,
                    amount: line.discount.toFixed(2),
                  })),
              },
            },
          });
          if (site) {
            await this.issueWithin(tx, created.id, actorId);
            const payload = {
              siteOrderId: site.siteOrderId,
              customer: site.customer,
              number: created.number,
              amount: created.total.toFixed(2),
            };
            await tx.auditLog.create({
              data: {
                actorId,
                action: 'SITE_ORDER_RECEIVED',
                entityType: 'Proforma',
                entityId: created.id,
                payload,
              },
            });
            const commercials = await tx.user.findMany({
              where: { status: 'ACTIVE', roles: { some: { role: { code: 'COMMERCIAL' } } } },
              select: { id: true },
            });
            if (commercials.length)
              await tx.auditLog.createMany({
                data: commercials.map(({ id: commercialId }) => ({
                  actorId,
                  action: 'SITE_ORDER_FOR_COMMERCIAL',
                  entityType: 'Proforma',
                  entityId: created.id,
                  payload: { ...payload, commercialId },
                })),
              });
            await tx.idempotencyKey.update({
              where: { key: 'SITE_ORDER:' + site.siteOrderId },
              data: { response: { id: created.id } },
            });
          }
          return created;
        }, SALES_TRANSACTION),
      );
    } catch (error: unknown) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        if (site) {
          const existing = await this.prisma.idempotencyKey.findUnique({
            where: { key: 'SITE_ORDER:' + site.siteOrderId },
          });
          const response = existing?.response;
          if (
            existing?.operation === 'SITE_ORDER_RECEIVE' &&
            response &&
            typeof response === 'object' &&
            !Array.isArray(response) &&
            typeof response['id'] === 'string'
          )
            return this.prisma.proforma.findUniqueOrThrow({ where: { id: response['id'] } });
        }
        throw new ConflictException('Numéro de devis déjà utilisé.');
      }
      throw error;
    }
  }
  async issue(id: string, actorId: string) {
    return retryWriteConflict(() =>
      this.prisma.$transaction((tx) => this.issueWithin(tx, id, actorId), SALES_TRANSACTION),
    );
  }

  private async issueWithin(tx: Prisma.TransactionClient, id: string, actorId: string) {
    await tx.$queryRaw`SELECT id FROM "Proforma" WHERE id = ${id}::uuid FOR UPDATE`;
    const proforma = await tx.proforma.findUnique({
      where: { id },
      include: { lines: { orderBy: { id: 'asc' } } },
    });
    if (!proforma) throw new NotFoundException('Devis introuvable.');
    await assertCommercialOwner(tx, actorId, proforma.commercialId);
    const storeIds = [...new Set(proforma.lines.map((line) => line.storeId))];
    await this.assertAccess(tx, storeIds, actorId);
    if (proforma.status !== DocumentStatus.DRAFT) throw new ConflictException('Devis déjà traité.');
    if (proforma.expiresAt && proforma.expiresAt <= new Date()) throw new ConflictException('Devis expiré.');
    await this.validateCataloguePrices(tx, goodsLines(proforma.lines));
    const updated = await tx.proforma.update({
      where: { id },
      data: { status: DocumentStatus.ISSUED, issuedAt: new Date() },
      include: { lines: { orderBy: { id: 'asc' } } },
    });
    await tx.auditLog.create({
      data: {
        actorId,
        action: 'PROFORMA_ISSUED',
        entityType: 'Proforma',
        entityId: id,
        ...(storeIds.length === 1 ? { storeId: storeIds[0] } : {}),
        payload: { storeIds, previousStatus: proforma.status },
      },
    });
    return updated;
  }

  async update(id: string, input: ProformaInput, actorId: string) {
    this.assertGoodsOnly(input);
    try {
      return await retryWriteConflict(() =>
        this.prisma.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT id FROM "Proforma" WHERE id = ${id}::uuid FOR UPDATE`;
          const existing = await tx.proforma.findUnique({ where: { id } });
          if (!existing) throw new NotFoundException('Devis introuvable.');
          await assertCommercialOwner(tx, actorId, existing.commercialId);
          const currentLines = await tx.proformaLine.findMany({
            where: { proformaId: id },
            select: { storeId: true, productId: true, unitPrice: true, quantity: true, discount: true },
          });
          await this.assertAccess(
            tx,
            currentLines.map((line) => line.storeId),
            actorId,
          );
          await this.assertAccess(
            tx,
            input.lines.map((line) => line.storeId),
            actorId,
          );
          if (existing.status !== DocumentStatus.DRAFT)
            throw new ConflictException('Seul un brouillon est modifiable.');
          await assertProformaAsSeen(tx, id, input.seenLineIds);
          // Un devis garde son vendeur ; s’il n’en a pas, il prend le responsable du nouveau client.
          let ownerId = existing.commercialId;
          if (input.customerId !== existing.customerId) {
            const customer = await lockCustomer(tx, input.customerId);
            if (!customer) throw new NotFoundException('Client introuvable.');
            ownerId ??= customer.commercialId;
          }
          if (input.expiresAt && new Date(input.expiresAt).getTime() <= Date.now())
            throw new ConflictException('La date d’expiration doit être future.');
          const products = await tx.product.findMany({
            where: { id: { in: input.lines.map((line) => line.productId) }, active: true },
            select: {
              id: true,
              isSolarPlant: true,
              taxRegimeId: true,
              taxRegime: { select: { rate: true, validFrom: true, validTo: true } },
            },
          });
          if (products.length !== new Set(input.lines.map((line) => line.productId)).size)
            throw new ConflictException('Produit inexistant ou inactif.');
          const companySettings = await tx.companySettings.findFirst({
            orderBy: { revision: 'desc' },
            select: { defaultTaxRate: true },
          });
          this.validateTaxRates(input.lines, products, companySettings?.defaultTaxRate ?? null);
          await this.validateCataloguePrices(tx, input.lines);
          const stores = await tx.store.findMany({
            where: { id: { in: input.lines.map((line) => line.storeId) }, status: 'ACTIVE' },
            select: { id: true },
          });
          if (stores.length !== new Set(input.lines.map((line) => line.storeId)).size)
            throw new ConflictException('Magasin inexistant ou inactif.');
          const { lines, total, installation } = await this.pricedLines(
            tx,
            input,
            actorId,
            currentLines.find(isInstallation)?.unitPrice ?? null,
            currentLines,
          );
          await tx.proformaLine.deleteMany({ where: { proformaId: id } });
          const updated = await tx.proforma.update({
            where: { id },
            data: {
              number: input.number ?? existing.number,
              customerId: input.customerId,
              commercialId: ownerId,
              expiresAt: input.expiresAt ? new Date(input.expiresAt) : null,
              total,
              lines: { create: lines },
            },
            include: { lines: { orderBy: { id: 'asc' } } },
          });
          const storeIds = [
            ...new Set([...currentLines.map((line) => line.storeId), ...lines.map((line) => line.storeId)]),
          ];
          await tx.auditLog.create({
            data: {
              actorId,
              action: 'PROFORMA_UPDATED',
              entityType: 'Proforma',
              entityId: id,
              ...(storeIds.length === 1 ? { storeId: storeIds[0] } : {}),
              payload: {
                storeIds,
                customerId: input.customerId,
                lineCount: lines.length,
                installation,
                discounts: lines
                  .filter((line) => line.discount.gt(0))
                  .map((line) => ({
                    productId: line.productId,
                    storeId: line.storeId,
                    amount: line.discount.toFixed(2),
                  })),
              },
            },
          });
          return updated;
        }, SALES_TRANSACTION),
      );
    } catch (error: unknown) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')
        throw new ConflictException('Numéro de devis déjà utilisé.');
      throw error;
    }
  }
  async transition(id: string, from: string, to: 'ACCEPTED' | 'CANCELLED' | 'EXPIRED', actorId: string) {
    return retryWriteConflict(() =>
      this.prisma.$transaction((tx) => this.transitionWithin(tx, id, from, to, actorId), SALES_TRANSACTION),
    );
  }

  private async transitionWithin(
    tx: Prisma.TransactionClient,
    id: string,
    from: string,
    to: 'ACCEPTED' | 'CANCELLED' | 'EXPIRED',
    actorId: string,
  ) {
    await tx.$queryRaw`SELECT id FROM "Proforma" WHERE id = ${id}::uuid FOR UPDATE`;
    const proforma = await tx.proforma.findUnique({
      where: { id },
      include: { lines: { orderBy: { id: 'asc' } } },
    });
    if (!proforma) throw new NotFoundException('Devis introuvable.');
    await assertCommercialOwner(tx, actorId, proforma.commercialId);
    const storeIds = [...new Set(proforma.lines.map((line) => line.storeId))];
    await this.assertAccess(tx, storeIds, actorId);
    if (proforma.status === DocumentStatus.EXPIRED && to === 'EXPIRED') return proforma;
    if (proforma.status !== from)
      throw new ConflictException('Le statut du devis proforma a changé. Rechargez le document.');
    const overdue = proforma.expiresAt !== null && proforma.expiresAt <= new Date();
    if (to === 'EXPIRED' && !overdue)
      throw new ConflictException('Le devis proforma ne peut expirer qu’après sa date de validité.');
    if (from === DocumentStatus.ISSUED && overdue && to !== 'EXPIRED')
      throw new ConflictException(
        'Le devis proforma a expiré. Enregistrez son expiration avant toute autre opération.',
      );
    const allowed =
      (from === DocumentStatus.ISSUED && (to === 'ACCEPTED' || to === 'CANCELLED' || to === 'EXPIRED')) ||
      (from === DocumentStatus.DRAFT && to === 'CANCELLED');
    if (!allowed) throw new ConflictException('Transition de statut non autorisée.');
    if (to === 'ACCEPTED' && proforma.expiresAt && proforma.expiresAt <= new Date())
      throw new ConflictException('Devis expiré.');
    const updated = await tx.proforma.update({
      where: { id },
      data: { status: to },
      include: { lines: { orderBy: { id: 'asc' } } },
    });
    await tx.auditLog.create({
      data: {
        actorId,
        action: `PROFORMA_${to}`,
        entityType: 'Proforma',
        entityId: id,
        ...(storeIds.length === 1 ? { storeId: storeIds[0] } : {}),
        payload: { storeIds, previousStatus: from, newStatus: to },
      },
    });
    return updated;
  }

  /** Fait passer un devis jusqu’à « accepté » dans la transaction de sa validation. */
  async approveWithin(
    tx: Prisma.TransactionClient,
    id: string,
    actorId: string,
    allowSharedSiteOrder = false,
  ) {
    await tx.$queryRaw`SELECT id FROM "Proforma" WHERE id = ${id}::uuid FOR UPDATE`;
    const proforma = await tx.proforma.findUnique({
      where: { id },
      select: { status: true, commercialId: true },
    });
    if (!proforma) throw new NotFoundException('Devis introuvable.');
    const claimedByCommercial = allowSharedSiteOrder
      ? await claimSiteOrderForValidation(tx, actorId, id)
      : false;
    if (claimedByCommercial && proforma.commercialId !== actorId)
      await tx.proforma.update({ where: { id }, data: { commercialId: actorId } });
    await assertCommercialOwner(tx, actorId, claimedByCommercial ? actorId : proforma.commercialId);
    if (proforma.status === DocumentStatus.ACCEPTED) return;
    if (proforma.status !== DocumentStatus.DRAFT && proforma.status !== DocumentStatus.ISSUED)
      throw new ConflictException('Un devis annulé ou expiré ne peut pas être validé.');
    if (proforma.status === DocumentStatus.DRAFT) await this.issueWithin(tx, id, actorId);
    await this.transitionWithin(tx, id, DocumentStatus.ISSUED, 'ACCEPTED', actorId);
  }
}
