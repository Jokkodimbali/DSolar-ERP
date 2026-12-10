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
});
