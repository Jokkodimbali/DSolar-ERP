import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { PrismaProductRepository } from './prisma-product.repository';

describe('Attribution automatique de TVA aux produits', () => {
  it('attribue le régime solaire aux batteries et le taux normal aux autres produits', async () => {
    const prisma = {
      category: { findUnique: jest.fn().mockResolvedValue(null) },
      taxRegime: {
        findUnique: jest.fn(({ where }: { where: { code: string } }) => Promise.resolve({ id: where.code })),
      },
      product: { create: jest.fn().mockResolvedValue({ id: 'product' }) },
    };
    const repository = new PrismaProductRepository(prisma as unknown as PrismaService);

    await repository.create({ name: 'Batterie solaire' });
    await repository.create({ name: 'Câble électrique' });

    expect(prisma.product.create).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ data: expect.objectContaining({ taxRegimeId: 'TVA-0' }) }),
    );
    expect(prisma.product.create).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ data: expect.objectContaining({ taxRegimeId: 'TVA-18' }) }),
    );
  });

  it('enregistre les prix de création dans l’historique tarifaire avec le produit', async () => {
    const prisma = {
      category: { findUnique: jest.fn().mockResolvedValue(null) },
      taxRegime: { findUnique: jest.fn().mockResolvedValue({ id: 'TVA-18' }) },
      product: { create: jest.fn().mockResolvedValue({ id: 'product', attributes: null }) },
    };
    const repository = new PrismaProductRepository(prisma as unknown as PrismaService);

    await repository.create({
      name: 'Câble électrique',
      initialSalePrice: '125000',
      initialPurchasePrice: '90000',
    });

    expect(prisma.product.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          prices: { create: { salePrice: '125000', purchasePrice: '90000' } },
        }),
      }),
    );
  });

  it('n’applique pas l’exonération solaire aux sections plomberie, électricité et agricole', async () => {
    const prisma = {
      category: { findUnique: jest.fn().mockResolvedValue({ name: 'Matériel plomberie' }) },
      $queryRaw: jest.fn().mockResolvedValue([{ code: 'DSOLAR-FAMILY-PLUMBING' }]),
      taxRegime: {
        findUnique: jest.fn(({ where }: { where: { code: string } }) => Promise.resolve({ id: where.code })),
      },
      product: { create: jest.fn().mockResolvedValue({ id: 'product', attributes: null }) },
    };
    const repository = new PrismaProductRepository(prisma as unknown as PrismaService);

    await repository.create({ name: 'Support de tuyau', categoryId: '00000000-0000-4000-8000-000000000103' });

    expect(prisma.product.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ taxRegimeId: 'TVA-18' }) }),
    );
  });

  const solarRepository = (current?: { name: string; attributes: Record<string, string> }) => {
    const prisma = {
      category: { findUnique: jest.fn().mockResolvedValue({ name: 'Matériel solaire' }) },
      $queryRaw: jest.fn().mockResolvedValue([{ code: 'DSOLAR-FAMILY-SOLAR' }]),
      taxRegime: {
        findUnique: jest.fn(({ where }: { where: { code: string } }) => Promise.resolve({ id: where.code })),
      },
      product: {
        create: jest.fn().mockResolvedValue({ id: 'product', attributes: null }),
        findUnique: jest.fn().mockResolvedValue(current ? { ...current, categoryId: 'solar' } : null),
        update: jest.fn().mockResolvedValue({ id: 'product', attributes: null }),
      },
    };
    return { prisma, repository: new PrismaProductRepository(prisma as unknown as PrismaService) };
  };

  it.each([
    ['Jinko 550 Wc', 'panel', 'TVA-0'],
    ['BYD 5 kWh', 'battery', 'TVA-0'],
    ['Victron 100/30', 'controller', 'TVA-0'],
    ['Onduleur avec panneau de contrôle', 'inverter', 'TVA-18'],
    ['Pompe pour panneau solaire', 'pump', 'TVA-18'],
    ['Support de panneau', 'other', 'TVA-0'],
    ['Deye 5 kW', 'inverter', 'TVA-18'],
  ])('décide la TVA du matériel solaire selon son type : %s (%s)', async (name, type, code) => {
    const { prisma, repository } = solarRepository();

    await repository.create({ name, categoryId: 'solar', attributes: { solar_product_type: type } });

    expect(prisma.product.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ taxRegimeId: code }) }),
    );
  });

  it('recalcule la TVA quand le type solaire change', async () => {
    const { prisma, repository } = solarRepository({
      name: 'Jinko 550 Wc',
      attributes: { solar_product_type: 'other' },
    });

    await repository.update('product', { attributes: { solar_product_type: 'panel' } });

    expect(prisma.product.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ taxRegimeId: 'TVA-0' }) }),
    );
  });
});
