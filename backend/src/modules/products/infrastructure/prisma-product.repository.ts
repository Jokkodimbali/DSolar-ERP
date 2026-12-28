import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { CommercialProductOption, ProductRepository, ProductSearch } from '../application/product.repository';
import { CreateProduct, UpdateProduct } from '../domain/product';
import {
  PRODUCT_FAMILY_KEYS,
  PRODUCT_FAMILY_ROOT_CODES,
  PRODUCT_TYPE_KEYS,
  type ProductFamilyKey,
} from '../domain/product-family';
import { normalizeProductAttributes } from '../domain/product-attributes';
import { INSTALLATION_PRODUCT_ID } from '../../sales/domain/installation';
@Injectable()
export class PrismaProductRepository implements ProductRepository {
  constructor(private readonly prisma: PrismaService) {}
  async list(active?: boolean) {
    const rows = await this.prisma.product.findMany({
      where: { id: { not: INSTALLATION_PRODUCT_ID }, ...(active === undefined ? {} : { active }) },
      orderBy: { name: 'asc' },
    });
    return rows.map((row) => this.toProductRecord(row));
  }
  async search(query: ProductSearch) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 25;
    const search = query.search?.trim();
    const where: Prisma.ProductWhereInput = {
      id: { not: INSTALLATION_PRODUCT_ID },
      active: query.active,
      categoryId: query.categoryId,
      brandId: query.brandId,
      taxRegimeId: query.taxRegimeId,
      isSolarPlant: query.isSolarPlant,
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: 'insensitive' } },
              { sku: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    if (query.family) {
      const rootCode = PRODUCT_FAMILY_ROOT_CODES[query.family];
      const familyCategories = await this.prisma.$queryRaw<Array<{ id: string }>>`
        WITH RECURSIVE family_categories(id) AS (
          SELECT id FROM "Category" WHERE code = ${rootCode}
          UNION
          SELECT child.id
          FROM "Category" child
          INNER JOIN family_categories parent ON child."parentId" = parent.id
        )
        SELECT id FROM family_categories
      `;
      const categoryIds = familyCategories.map(({ id }) => id);
      where.categoryId = query.categoryId
        ? categoryIds.includes(query.categoryId)
          ? query.categoryId
          : { in: [] }
        : { in: categoryIds };
    }
    const [items, total] = await Promise.all([
      this.prisma.product.findMany({
        where,
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        skip: (page - 1) * limit,
        take: limit,
        include: {
          stocks: {
            where: { storeId: { in: query.visibleStoreIds ?? [] } },
            select: { store: { select: { id: true, name: true } } },
            orderBy: { store: { name: 'asc' } },
          },
        },
      }),
      this.prisma.product.count({ where }),
    ]);
    return {
      items: items.map(({ stocks, ...product }) => ({
        ...this.toProductRecord(product),
        stores: stocks.map(({ store }) => store),
      })),
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
    };
  }
  async commercialOptions(ids: string[], storeIds: string[]): Promise<CommercialProductOption[]> {
    if (!ids.length) return [];
    const now = new Date();
    const [rows, companySettings] = await Promise.all([
      this.prisma.product.findMany({
        where: { id: { in: ids }, active: true },
        select: {
          id: true,
          sku: true,
          name: true,
          unit: true,
          categoryId: true,
          attributes: true,
          taxRegimeId: true,
          taxRegime: { select: { rate: true, validFrom: true, validTo: true } },
          prices: {
            where: { validFrom: { lte: now }, OR: [{ validTo: null }, { validTo: { gt: now } }] },
            orderBy: { validFrom: 'desc' },
            take: 1,
            select: { salePrice: true },
          },
          stocks: {
            where: { storeId: { in: storeIds } },
            select: { storeId: true, quantity: true, reserved: true, store: { select: { name: true } } },
          },
        },
      }),
      this.prisma.companySettings.findFirst({
        orderBy: { revision: 'desc' },
        select: { defaultTaxRate: true },
      }),
    ]);
    const categoryFamilies = new Map(
      await Promise.all(
        [...new Set(rows.flatMap((row) => (row.categoryId ? [row.categoryId] : [])))].map(
          async (id) => [id, await this.familyForCategory(id)] as const,
        ),
      ),
    );
    return rows.map((row) => {
      const attributes = (row.attributes ?? {}) as Record<string, unknown>;
      const family =
        (row.categoryId ? categoryFamilies.get(row.categoryId) : null) ??
        PRODUCT_FAMILY_KEYS.find((key) => attributes[PRODUCT_TYPE_KEYS[key]]) ??
        null;
      const taxRegimeIsValid =
        row.taxRegime &&
        (!row.taxRegime.validFrom || row.taxRegime.validFrom <= now) &&
        (!row.taxRegime.validTo || row.taxRegime.validTo > now);
      const taxRate = row.taxRegimeId
        ? taxRegimeIsValid
          ? row.taxRegime!.rate.toFixed(4)
          : null
        : (companySettings?.defaultTaxRate.toFixed(4) ?? null);
      return {
        id: row.id,
        sku: row.sku,
        name: row.name,
        unit: row.unit,
        family,
        salePrice: row.prices[0]?.salePrice.toFixed(2) ?? null,
        taxRate,
        stocks: row.stocks.map((stock) => ({
          storeId: stock.storeId,
          storeName: stock.store.name,
          available: stock.quantity.sub(stock.reserved).toFixed(3),
        })),
      };
    });
  }
  async findById(id: string) {
    const product = await this.prisma.product.findUnique({ where: { id } });
    return product ? this.toProductRecord(product) : null;
  }
  async familyForCategory(categoryId: string): Promise<ProductFamilyKey | null> {
    const rows = await this.prisma.$queryRaw<Array<{ code: string }>>`
      WITH RECURSIVE category_path(id, "parentId", code) AS (
        SELECT id, "parentId", code FROM "Category" WHERE id = ${categoryId}::uuid
        UNION ALL
        SELECT parent.id, parent."parentId", parent.code
        FROM "Category" parent
        INNER JOIN category_path child ON child."parentId" = parent.id
      )
      SELECT code FROM category_path
      WHERE code IN (${Prisma.join(Object.values(PRODUCT_FAMILY_ROOT_CODES))})
      LIMIT 1
    `;
    const rootCode = rows[0]?.code;
    return (
      (Object.entries(PRODUCT_FAMILY_ROOT_CODES).find(([, code]) => code === rootCode)?.[0] as
        ProductFamilyKey | undefined) ?? null
    );
  }
  async create(input: CreateProduct) {
    try {
      const taxRegimeId = await this.taxRegimeFor(input.name, input.categoryId ?? null, input.attributes);
      const product = await this.prisma.product.create({
        data: {
          name: input.name,
          description: input.description,
          attributes: input.attributes ?? {},
          unit: input.unit,
          isSolarPlant: input.isSolarPlant,
          categoryId: input.categoryId ?? undefined,
          brandId: input.brandId ?? undefined,
          taxRegimeId,
          ...(input.initialSalePrice === undefined
            ? {}
            : {
                prices: {
                  create: {
                    salePrice: input.initialSalePrice,
                    ...(input.initialPurchasePrice === undefined
                      ? {}
                      : { purchasePrice: input.initialPurchasePrice }),
                  },
                },
              }),
        },
      });
      return this.toProductRecord(product);
    } catch (e: unknown) {
      this.mapError(e);
      throw e;
    }
  }
  async update(id: string, input: UpdateProduct) {
    try {
      let taxRegimeId: string | undefined;
      if (
        input.name !== undefined ||
        input.categoryId !== undefined ||
        input.taxRegimeId !== undefined ||
        input.attributes !== undefined
      ) {
        const current = await this.prisma.product.findUnique({
          where: { id },
          select: { name: true, categoryId: true, attributes: true },
        });
        if (!current) throw new NotFoundException('Produit introuvable.');
        taxRegimeId = await this.taxRegimeFor(
          input.name ?? current.name,
          input.categoryId === undefined ? current.categoryId : input.categoryId,
          input.attributes ?? normalizeProductAttributes(current.attributes),
        );
      }
      const product = await this.prisma.product.update({
        where: { id },
        data: { ...input, ...(taxRegimeId ? { taxRegimeId } : {}) },
      });
      return this.toProductRecord(product);
    } catch (e: unknown) {
      this.mapError(e);
      throw e;
    }
  }
  async setActive(id: string, active: boolean) {
    try {
      const product = await this.prisma.product.update({ where: { id }, data: { active } });
      return this.toProductRecord(product);
    } catch (e: unknown) {
      this.mapError(e);
      throw e;
    }
  }
  private async taxRegimeFor(
    name: string,
    categoryId: string | null,
    attributes?: CreateProduct['attributes'],
  ): Promise<string> {
    const category = categoryId
      ? await this.prisma.category.findUnique({ where: { id: categoryId }, select: { name: true } })
      : null;
    const label = `${name} ${category?.name ?? ''}`
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
    // Le type choisi dans la fiche prime sur le nom ; sans type décisif, le nom tranche (supports, kits).
    const type = attributes?.solar_product_type ?? '';
    let solarExemption =
      !label.includes('control box') &&
      (['panel', 'battery', 'controller'].includes(type) ||
        (!['inverter', 'pump'].includes(type) && /(batter|panneau|regulateur|support)/.test(label)));
    // L’exonération vise le matériel solaire, pas un « support de tuyau » de plomberie.
    if (solarExemption && categoryId) {
      const family = await this.familyForCategory(categoryId);
      solarExemption = family === null || family === 'solar';
    }
    const code = solarExemption ? 'TVA-0' : 'TVA-18';
    const regime = await this.prisma.taxRegime.findUnique({ where: { code }, select: { id: true } });
    if (!regime) throw new ConflictException('Le régime fiscal automatique est absent de la base.');
    return regime.id;
  }
  private toProductRecord<T extends { attributes: Prisma.JsonValue | null }>(product: T) {
    return { ...product, attributes: normalizeProductAttributes(product.attributes) };
  }
  private mapError(e: unknown) {
    if (e instanceof Prisma.PrismaClientKnownRequestError) {
      if (e.code === 'P2002') throw new ConflictException('Cette référence de produit existe déjà.');
      if (e.code === 'P2003') throw new BadReferenceException();
      if (e.code === 'P2025') throw new NotFoundException('Produit introuvable.');
    }
  }
}
class BadReferenceException extends ConflictException {
  constructor() {
    super('Catégorie, marque ou régime fiscal invalide.');
  }
}
