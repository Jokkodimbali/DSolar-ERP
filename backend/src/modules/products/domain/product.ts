export interface ProductRecord {
  id: string;
  sku: string;
  name: string;
  description: string | null;
  unit: string;
  active: boolean;
  categoryId: string | null;
  brandId: string | null;
  taxRegimeId: string | null;
  isSolarPlant: boolean;
  stores?: { id: string; name: string }[];
}
export interface CreateProduct {
  name: string;
  description?: string | null;
  unit?: string;
  categoryId?: string | null;
  brandId?: string | null;
  taxRegimeId?: string | null;
  isSolarPlant?: boolean;
}
export type NewProduct = CreateProduct;
export interface UpdateProduct {
  name?: string;
  description?: string | null;
  unit?: string;
  categoryId?: string | null;
  brandId?: string | null;
  taxRegimeId?: string | null;
  isSolarPlant?: boolean;
}
