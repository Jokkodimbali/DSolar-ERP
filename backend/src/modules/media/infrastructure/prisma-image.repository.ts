import { retryWriteConflict } from '../../../infrastructure/prisma/retry-write-conflict';
import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { ImageInput, ImageRepository, ProductAssetKind } from '../application/image.port';
import { INTERNAL_ROLES } from '../../identity/domain/internal-permissions';

const metadata = { id: true, mimeType: true, createdAt: true } as const;
const isProductAsset = (kind: string) => kind === 'PRODUCT_PHOTO' || kind === 'PRODUCT_SHEET';

@Injectable()
export class PrismaImageRepository implements ImageRepository {
  constructor(private readonly prisma: PrismaService) {}

  private async authorize(
    tx: Prisma.TransactionClient | PrismaService,
    actorId: string,
    permission?: string,
  ) {
    const user = await tx.user.findFirst({
      where: {
        id: actorId,
        status: 'ACTIVE',
        roles: {
          some: {
            role: {
              code: { in: [...INTERNAL_ROLES] },
              ...(permission ? { permissions: { some: { permission: { code: permission } } } } : {}),
            },
          },
        },
      },
      select: { roles: { select: { role: { select: { code: true } } } } },
    });
    if (!user) throw new ForbiddenException('Accès aux images non autorisé.');
    return user;
  }

  private async authorizeCompanyBrandRead(
    tx: Prisma.TransactionClient | PrismaService,
    actorId: string,
  ): Promise<void> {
    const user = await tx.user.findFirst({
      where: {
        id: actorId,
        status: 'ACTIVE',
        roles: {
          some: {
            role: {
              OR: [
                { code: { in: [...INTERNAL_ROLES] } },
                {
                  permissions: {
                    some: {
                      permission: {
                        code: {
                          in: ['sales.read', 'sales.manage', 'products.read', 'stores.read'],
                        },
                      },
                    },
                  },
                },
              ],
            },
          },
        },
      },
      select: { id: true },
    });
    if (!user) throw new ForbiddenException('Accès aux images non autorisé.');
  }

  save(actorId: string, input: ImageInput) {
    return retryWriteConflict(() =>
      this.prisma.$transaction(
        async (tx) => {
          const forProduct = isProductAsset(input.kind);
          const user = await this.authorize(tx, actorId, forProduct ? 'products.manage' : 'users.manage');
          if (!forProduct && !user.roles.some((row) => row.role.code === 'ADMIN'))
            throw new ForbiddenException('Seul le administrateur peut téléverser les éléments de marque.');
          if (
            forProduct &&
            (!input.productId ||
              !(await tx.product.findUnique({ where: { id: input.productId }, select: { id: true } })))
          )
            throw new NotFoundException('Produit introuvable.');
          const image = await tx.imageAsset.create({
            data: {
              kind: input.kind,
              productId: input.productId,
              mimeType: input.mimeType,
              data: Uint8Array.from(input.data),
            },
            select: metadata,
          });
          await tx.auditLog.create({
            data: {
              actorId,
              action: `${input.kind}_UPLOADED`,
              entityType: 'ImageAsset',
              entityId: image.id,
              payload: { kind: input.kind, productId: input.productId ?? null },
            },
          });
          return image;
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      ),
    );
  }

  async get(actorId: string, id: string) {
    const item = await this.prisma.imageAsset.findUnique({ where: { id }, select: { kind: true } });
    if (!item) return null;
    if (!isProductAsset(item.kind)) await this.authorizeCompanyBrandRead(this.prisma, actorId);
    else await this.authorize(this.prisma, actorId, 'products.read');
    return this.prisma.imageAsset.findUnique({ where: { id }, select: { mimeType: true, data: true } });
  }

  latestProduct(actorId: string, productId: string, kind: ProductAssetKind) {
    return this.authorize(this.prisma, actorId, 'products.read').then(() =>
      this.prisma.imageAsset.findFirst({
        where: { kind, productId },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        select: metadata,
      }),
    );
  }
}
