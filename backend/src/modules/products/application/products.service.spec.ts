import { NotFoundException } from '@nestjs/common';
import { ProductsService } from './products.service';
import { ProductRepository } from './product.repository';
const mock = (): jest.Mocked<ProductRepository> => ({
  list: jest.fn(),
  search: jest.fn(),
  commercialOptions: jest.fn(),
  findById: jest.fn(),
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
});
