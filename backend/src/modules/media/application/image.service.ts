import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { IMAGE_REPOSITORY, ImageKind, ImageRepository, ProductAssetKind } from './image.port';
import { preparePdfImage } from '../../../shared/pdf-image';
import { validateImage, validateSheet } from '../domain/image-validation';

@Injectable()
export class ImageService {
  constructor(@Inject(IMAGE_REPOSITORY) private readonly repository: ImageRepository) {}

  async upload(actorId: string, kind: ImageKind, data?: Buffer, productId?: string) {
    const mimeType = validateImage(data);
    if (!data) throw new Error('Image manquante après validation.');
    {
      try {
        preparePdfImage(data, mimeType);
      } catch {
        throw new BadRequestException(
          'Image corrompue ou incompatible : utilisez un JPEG RVB ou un PNG 8 bits non entrelacé, de 4 mégapixels maximum.',
        );
      }
    }
    const image = await this.repository.save(actorId, { kind, productId, mimeType, data });
    return { ...image, url: '/api/v1/media/images/' + image.id, message: 'Image téléversée avec succès.' };
  }

  async uploadSheet(actorId: string, productId: string, data?: Buffer) {
    const mimeType = validateSheet(data);
    const sheet = await this.repository.save(actorId, {
      kind: 'PRODUCT_SHEET',
      productId,
      mimeType,
      data: data!,
    });
    return { ...sheet, url: '/api/v1/media/images/' + sheet.id };
  }

  async get(actorId: string, id: string) {
    const image = await this.repository.get(actorId, id);
    if (!image) throw new NotFoundException('Image introuvable.');
    return image;
  }

  latestProduct(actorId: string, productId: string) {
    return this.latest(actorId, productId, 'PRODUCT_PHOTO');
  }

  latestSheet(actorId: string, productId: string) {
    return this.latest(actorId, productId, 'PRODUCT_SHEET');
  }

  private async latest(actorId: string, productId: string, kind: ProductAssetKind) {
    const asset = await this.repository.latestProduct(actorId, productId, kind);
    return asset ? { ...asset, url: '/api/v1/media/images/' + asset.id } : null;
  }
}
