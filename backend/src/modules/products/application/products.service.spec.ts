import { BadRequestException, NotFoundException } from '@nestjs/common';
import { ProductsService } from './products.service';
import { ProductRepository } from './product.repository';
const mock = (): jest.Mocked<ProductRepository> => ({
  list: jest.fn(),
  search: jest.fn(),
  commercialOptions: jest.fn(),
  findById: jest.fn(),
  familyForCategory: jest.fn(),
  create: jest.fn(),
  update: jest.fn(),
  setActive: jest.fn(),
});
describe('ProductsService', () => {
  it('normalise le nom et laisse la référence être générée par la base', async () => {
    const repo = mock();
    repo.create.mockImplementation(async (x) => ({
      ...x,
      id: 'id',
      sku: 'DSA-00000001',
      description: null,
      active: true,
      categoryId: null,
      brandId: null,
      taxRegimeId: null,
      isSolarPlant: false,
      unit: x.unit ?? 'PIECE',
    }));
    const svc = new ProductsService(repo);
    await svc.create({ name: ' Panneau ', unit: 'piece' });
    expect(repo.create).toHaveBeenCalledWith(expect.objectContaining({ name: 'Panneau', unit: 'PIECE' }));
  });
  it('refuse un produit inexistant', async () => {
    const repo = mock();
    repo.findById.mockResolvedValue(null);
    await expect(new ProductsService(repo).get('id')).rejects.toThrow(NotFoundException);
  });

  it('exige le prix initial et la catégorie correspondante pour un produit de famille', async () => {
    const repo = mock();
    repo.familyForCategory.mockResolvedValue('solar');
    const service = new ProductsService(repo);
    const input = {
      name: 'Panneau 550 W',
      categoryId: 'solar-category',
      attributes: {
        solar_product_type: 'panel',
        solar_power: '550 Wc',
        solar_voc: '49 V',
        solar_vmp: '40 V',
        solar_isc: '14 A',
        solar_imp: '13 A',
      },
    };
    await expect(service.create(input)).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.create({ ...input, initialSalePrice: '145000' })).resolves.toBeUndefined();
    expect(repo.create).toHaveBeenCalledWith(
      expect.objectContaining({ initialSalePrice: '145000', categoryId: 'solar-category' }),
    );
  });

  it('refuse un prix invalide et les caractéristiques de familles mélangées', async () => {
    const repo = mock();
    repo.familyForCategory.mockResolvedValue('solar');
    const service = new ProductsService(repo);
    await expect(
      service.create({
        name: 'Panneau',
        initialSalePrice: '-1',
        attributes: {},
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.create({
        name: 'Matériel mixte',
        categoryId: 'solar-category',
        initialSalePrice: '10',
        attributes: { solar_product_type: 'other', agri_product_type: 'other' },
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('réserve l’option centrale solaire au matériel solaire', async () => {
    const repo = mock();
    repo.familyForCategory.mockResolvedValue('plumbing');
    const service = new ProductsService(repo);
    await expect(
      service.create({ name: 'Tube PVC', categoryId: 'plumbing-category', isSolarPlant: true }),
    ).rejects.toThrow(/centrale solaire/i);
    repo.findById.mockResolvedValue({
      id: 'id',
      categoryId: 'plumbing-category',
      isSolarPlant: false,
    } as Awaited<ReturnType<ProductRepository['findById']>>);
    await expect(service.update('id', { isSolarPlant: true })).rejects.toThrow(/centrale solaire/i);
    expect(repo.create).not.toHaveBeenCalled();
    expect(repo.update).not.toHaveBeenCalled();
  });

  it('accepte une centrale solaire dans la section solaire', async () => {
    const repo = mock();
    repo.familyForCategory.mockResolvedValue('solar');
    await new ProductsService(repo).create({
      name: 'Centrale 5 kW',
      categoryId: 'solar-category',
      isSolarPlant: true,
    });
    expect(repo.create).toHaveBeenCalledWith(expect.objectContaining({ isSolarPlant: true }));
  });
});
