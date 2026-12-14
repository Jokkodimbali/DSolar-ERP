import { CreateProduct, ProductRecord, UpdateProduct } from '../domain/product';
import type { ProductFamilyKey } from '../domain/product-family';
export interface ProductSearch {
  page?: number;
  limit?: number;
  search?: string;
  active?: boolean;
  categoryId?: string;
  brandId?: string;
  taxRegimeId?: string;
  isSolarPlant?: boolean;
  family?: ProductFamilyKey;
  visibleStoreIds?: string[];
}
export interface CommercialProductOption {
  id: string;
  sku: string;
  name: string;
  unit: string;
  salePrice: string | null;
  taxRate: string | null;
  stocks: { storeId: string; storeName: string; available: string }[];
  family: ProductFamilyKey | null;
}
import { PageResult } from '../../../infrastructure/http/page-query.dto';

export const PRODUCT_REPOSITORY = Symbol('PRODUCT_REPOSITORY');
export interface ProductRepository {
  list(active?: boolean): Promise<ProductRecord[]>;
  search(query: ProductSearch): Promise<PageResult<ProductRecord>>;
  commercialOptions(ids: string[], storeIds: string[]): Promise<CommercialProductOption[]>;
  findById(id: string): Promise<ProductRecord | null>;
  familyForCategory(categoryId: string): Promise<ProductFamilyKey | null>;
  create(input: CreateProduct): Promise<ProductRecord>;
  update(id: string, input: UpdateProduct): Promise<ProductRecord>;
  setActive(id: string, active: boolean): Promise<ProductRecord>;
}
