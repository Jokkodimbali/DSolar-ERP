export const IMAGE_REPOSITORY = Symbol('IMAGE_REPOSITORY');

export type ProductAssetKind = 'PRODUCT_PHOTO' | 'PRODUCT_SHEET';
export type ImageKind = 'COMPANY_LOGO' | 'COMPANY_STAMP' | 'COMPANY_SIGNATURE' | ProductAssetKind;
export type ImageMime = 'image/png' | 'image/jpeg';

export interface ImageInput {
  kind: ImageKind;
  productId?: string;
  mimeType: ImageMime | 'application/pdf';
  data: Buffer;
}

export interface ImageMetadata {
  id: string;
  mimeType: string;
  createdAt: Date;
}

export interface ImageRepository {
  save(actorId: string, input: ImageInput): Promise<ImageMetadata>;
  get(actorId: string, id: string): Promise<{ mimeType: string; data: Uint8Array } | null>;
  latestProduct(actorId: string, productId: string, kind: ProductAssetKind): Promise<ImageMetadata | null>;
}
