import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { CommercialProductOption, ProductRepository, ProductSearch } from '../application/product.repository';
import { CreateProduct, UpdateProduct } from '../domain/product';
@Injectable()
export class PrismaProductRepository implements ProductRepository {
  constructor(private readonly prisma: PrismaService) {}
  list(active?: boolean) {
    return this.prisma.product.findMany({
      where: active === undefined ? {} : { active },
      orderBy: { name: 'asc' },
    });
  }
  async search(query: ProductSearch) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 25;
    const search = query.search?.trim();
    const where: Prisma.ProductWhereInput = {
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
        ...product,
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
    return rows.map((row) => {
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
  findById(id: string) {
    return this.prisma.product.findUnique({ where: { id } });
  }
  async create(input: CreateProduct) {
    try {
      return await this.prisma.product.create({
        data: {
          name: input.name,
          description: input.description,
          unit: input.unit,
          isSolarPlant: input.isSolarPlant,
          categoryId: input.categoryId ?? undefined,
          brandId: input.brandId ?? undefined,
          taxRegimeId: input.taxRegimeId ?? undefined,
        },
      });
    } catch (e: unknown) {
      this.mapError(e);
      throw e;
    }
  }
  async update(id: string, input: UpdateProduct) {
    try {
      return await this.prisma.product.update({ where: { id }, data: input });
    } catch (e: unknown) {
      this.mapError(e);
      throw e;
    }
  }
  async setActive(id: string, active: boolean) {
    try {
      return await this.prisma.product.update({ where: { id }, data: { active } });
    } catch (e: unknown) {
      this.mapError(e);
      throw e;
    }
  }
  private mapError(e: unknown) {
    if (e instanceof Prisma.PrismaClientKnownRequestError) {
      if (e.code === 'P2002') throw new ConflictException('Ce SKU existe déjà.');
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
