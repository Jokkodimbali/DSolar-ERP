import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { CreateProduct, UpdateProduct } from '../domain/product';
import {
  CommercialProductOption,
  PRODUCT_REPOSITORY,
  ProductRepository,
  ProductSearch,
} from './product.repository';
import {
  normalizeProductAttributes,
  validateProductAttributeFamily,
  validateProductFamilyCategory,
} from '../domain/product-attributes';
import type { ProductFamilyKey } from '../domain/product-family';

const normalizeInitialPrice = (value: string | undefined, label: string): string | undefined => {
  if (value === undefined) return undefined;
  const normalized = value.trim().replace(',', '.');
  if (!/^(0|[1-9]\d{0,14})(\.\d{1,2})?$/.test(normalized))
    throw new BadRequestException(`${label} doit être un montant valide avec deux décimales maximum.`);
  return normalized;
};

const ensureFamilyCategory = async (
  repository: ProductRepository,
  family: ProductFamilyKey | null,
  categoryId: string | null | undefined,
): Promise<void> => {
  if (!family) return;
  if (!categoryId) throw new BadRequestException('Sélectionnez une catégorie de la famille de matériel.');
  try {
    validateProductFamilyCategory(family, await repository.familyForCategory(categoryId));
  } catch (error: unknown) {
    throw new BadRequestException(error instanceof Error ? error.message : 'Catégorie de matériel invalide.');
  }
};
const ensureSolarPlantAllowed = async (
  repository: ProductRepository,
  categoryId: string | null | undefined,
): Promise<void> => {
  if (!categoryId) return;
  const family = await repository.familyForCategory(categoryId);
  if (family && family !== 'solar')
    throw new BadRequestException('L’option centrale solaire est réservée au matériel solaire.');
};
@Injectable()
export class ProductsService {
  constructor(@Inject(PRODUCT_REPOSITORY) private readonly repository: ProductRepository) {}
  list(active?: boolean) {
    return this.repository.list(active);
  }
  search(query: ProductSearch, visibleStoreIds: string[] = []) {
    return this.repository.search({ ...query, visibleStoreIds });
  }
  commercialOptions(ids: string[], storeIds: string[]): Promise<CommercialProductOption[]> {
    return this.repository.commercialOptions(ids, storeIds);
  }
  async get(id: string) {
    const product = await this.repository.findById(id);
    if (!product) throw new NotFoundException('Produit introuvable.');
    return product;
  }
  async create(input: CreateProduct) {
    const name = input.name.trim();
    if (!name) throw new BadRequestException('Le nom du produit est obligatoire.');
    let attributes;
    let family: ProductFamilyKey | null;
    try {
      attributes = normalizeProductAttributes(input.attributes);
      family = validateProductAttributeFamily(attributes);
    } catch (error: unknown) {
      throw new BadRequestException(error instanceof Error ? error.message : 'Caractéristiques invalides.');
    }
    await ensureFamilyCategory(this.repository, family, input.categoryId);
    if (input.isSolarPlant) await ensureSolarPlantAllowed(this.repository, input.categoryId);
    const initialSalePrice = normalizeInitialPrice(input.initialSalePrice, 'Le prix de vente');
    const initialPurchasePrice = normalizeInitialPrice(input.initialPurchasePrice, 'Le prix d’achat');
    if (family && !initialSalePrice)
      throw new BadRequestException('Le prix de vente initial est obligatoire pour ce matériel.');
    if (initialPurchasePrice && !initialSalePrice)
      throw new BadRequestException('Saisissez le prix de vente avec le prix d’achat de référence.');
    return this.repository.create({
      name,
      description: input.description,
      attributes,
      categoryId: input.categoryId,
      brandId: input.brandId,
      taxRegimeId: input.taxRegimeId,
      isSolarPlant: input.isSolarPlant,
      unit: input.unit?.trim().toUpperCase() || 'PIECE',
      ...(initialSalePrice === undefined ? {} : { initialSalePrice }),
      ...(initialPurchasePrice === undefined ? {} : { initialPurchasePrice }),
    });
  }
  async update(id: string, input: UpdateProduct) {
    const current = await this.get(id);
    const name = input.name?.trim();
    if (input.name !== undefined && !name)
      throw new BadRequestException('Le nom du produit est obligatoire.');
    const unit = input.unit?.trim().toUpperCase();
    if (input.unit !== undefined && !unit)
      throw new BadRequestException('L’unité du produit est obligatoire.');
    let attributes: ReturnType<typeof normalizeProductAttributes> | undefined;
    if (input.attributes !== undefined) {
      try {
        attributes = normalizeProductAttributes(input.attributes);
        const family = validateProductAttributeFamily(attributes);
        await ensureFamilyCategory(
          this.repository,
          family,
          input.categoryId === undefined ? current.categoryId : input.categoryId,
        );
      } catch (error: unknown) {
        if (error instanceof BadRequestException) throw error;
        throw new BadRequestException(error instanceof Error ? error.message : 'Caractéristiques invalides.');
      }
    } else if (input.categoryId !== undefined && current.attributes) {
      try {
        const family = validateProductAttributeFamily(current.attributes);
        await ensureFamilyCategory(this.repository, family, input.categoryId);
      } catch (error: unknown) {
        if (error instanceof BadRequestException) throw error;
        throw new BadRequestException(
          error instanceof Error ? error.message : 'Catégorie de matériel invalide.',
        );
      }
    }
    const changesSolarPlant = input.isSolarPlant !== undefined || input.categoryId !== undefined;
    if (changesSolarPlant && (input.isSolarPlant ?? current.isSolarPlant))
      await ensureSolarPlantAllowed(
        this.repository,
        input.categoryId === undefined ? current.categoryId : input.categoryId,
      );
    return this.repository.update(id, {
      ...input,
      ...(attributes === undefined ? {} : { attributes }),
      ...(name !== undefined ? { name } : {}),
      ...(unit !== undefined ? { unit } : {}),
    });
  }
  async setActive(id: string, active: boolean) {
    const product = await this.get(id);
    return product.active === active ? product : this.repository.setActive(id, active);
  }
}
