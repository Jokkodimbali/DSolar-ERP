import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { PrismaProductRepository } from './prisma-product.repository';

const row = (id: string, categoryId: string | null, attributes: Record<string, string> = {}) => ({
  id,
  sku: id,
  name: id,
  unit: 'PIECE',
  categoryId,
  attributes,
  taxRegimeId: null,
  taxRegime: null,
  prices: [],
  stocks: [],
});

describe('PrismaProductRepository.commercialOptions', () => {
  it('indique la section de chaque produit, par sa catégorie puis par sa fiche technique', async () => {
    const prisma = {
      product: {
        findMany: jest
          .fn()
          .mockResolvedValue([
            row('cable', 'c-elec'),
            row('cable-2', 'c-elec'),
            row('tube', null, { plumbing_product_type: 'pipe' }),
            row('divers', null),
          ]),
      },
      companySettings: { findFirst: jest.fn().mockResolvedValue(null) },
      $queryRaw: jest.fn().mockResolvedValue([{ code: 'DSOLAR-FAMILY-ELECTRICITY' }]),
    };
    const repository = new PrismaProductRepository(prisma as unknown as PrismaService);

    const options = await repository.commercialOptions(['cable', 'cable-2', 'tube', 'divers'], []);

    expect(options.map(({ id, family }) => [id, family])).toEqual([
      ['cable', 'electricity'],
      ['cable-2', 'electricity'],
      ['tube', 'plumbing'],
      ['divers', null],
    ]);
    // Une seule recherche par catégorie, même pour cent produits.
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
  });
});
