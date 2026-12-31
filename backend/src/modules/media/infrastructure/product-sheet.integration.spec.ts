import { randomUUID } from 'node:crypto';
import { assertLocalIntegrationDatabase } from '../../../infrastructure/prisma/local-integration-database';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { ImageService } from '../application/image.service';
import { PrismaImageRepository } from './prisma-image.repository';

const integration = process.env.TREASURY_INTEGRATION === '1' ? describe : describe.skip;

integration('Fiche technique d’un produit', () => {
  const prisma = new PrismaService();
  const service = new ImageService(new PrismaImageRepository(prisma));
  // 3 Mo : au-delà de la limite des photos, sous celle des fiches.
  const pdf = Buffer.concat([
    Buffer.from('%PDF-1.4\n'),
    Buffer.alloc(3 * 1024 * 1024, 32),
    Buffer.from('\n%%EOF\n'),
  ]);
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DQAAAEgQGALFXOsAAAAABJRU5ErkJggg==',
    'base64',
  );
  let actorId: string;
  let productId: string;

  beforeAll(async () => {
    assertLocalIntegrationDatabase(process.env);
    await prisma.$connect();
    const suffix = randomUUID().slice(0, 8);
    const role = await prisma.role.upsert({
      where: { code: 'ADMIN' },
      update: {},
      create: { code: 'ADMIN', name: 'Administrateur' },
    });
    for (const code of ['products.manage', 'products.read']) {
      const permission = await prisma.permission.upsert({
        where: { code },
        update: {},
        create: { code, description: code },
      });
      await prisma.rolePermission.upsert({
        where: { roleId_permissionId: { roleId: role.id, permissionId: permission.id } },
        update: {},
        create: { roleId: role.id, permissionId: permission.id },
      });
    }
    const actor = await prisma.user.create({
      data: {
        email: `fiche-${suffix}@example.test`,
        fullName: 'Fiche',
        passwordHash: 'x',
        roles: { create: { roleId: role.id } },
      },
    });
    const product = await prisma.product.create({
      data: { sku: 'PDF-' + suffix, name: 'Onduleur ' + suffix },
    });
    actorId = actor.id;
    productId = product.id;
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('enregistre le PDF et le rend au personnel', async () => {
    const saved = await service.uploadSheet(actorId, productId, pdf);
    expect((await service.latestSheet(actorId, productId))?.id).toBe(saved.id);
    const file = await service.get(actorId, saved.id);
    expect(file.mimeType).toBe('application/pdf');
    expect(file.data.byteLength).toBe(pdf.length);
  });

  it('ne confond pas la fiche avec la photo', async () => {
    const photo = await service.upload(actorId, 'PRODUCT_PHOTO', png, productId);
    await service.uploadSheet(actorId, productId, pdf);
    expect((await service.latestProduct(actorId, productId))?.id).toBe(photo.id);
  });

  it('refuse dans la base un PDF présenté comme photo', async () => {
    await expect(
      prisma.imageAsset.create({
        data: {
          kind: 'PRODUCT_PHOTO',
          productId,
          mimeType: 'application/pdf',
          data: Uint8Array.from(pdf.subarray(0, 100)),
        },
      }),
    ).rejects.toThrow();
  });
});
