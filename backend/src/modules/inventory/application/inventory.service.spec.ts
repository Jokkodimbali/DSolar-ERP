import { BadRequestException } from '@nestjs/common';
import { InventoryService } from './inventory.service';
import { InventoryRepository } from './inventory.port';
import { CompanySettingsService } from '../../settings/application/company-settings.service';
describe('InventoryService', () => {
  const repository: InventoryRepository = {
    assignProductsToStore: jest.fn(),
    movements: jest.fn(),
    searchStock: jest.fn(),
    listStoreStock: jest.fn(),
    stockSummary: jest.fn(),
    stockAlerts: jest.fn(),
    getBalance: jest.fn(),
    adjust: jest.fn(),
  };
  const applicationPreferences = jest
    .fn()
    .mockResolvedValue({ timeZone: 'Africa/Dakar', lowStockThreshold: 5 });
  const settings = { applicationPreferences } as unknown as CompanySettingsService;
  const service = new InventoryService(repository, settings);
  const valid = {
    storeId: 's',
    productId: 'p',
    actorId: 'u',
    quantity: '2.500',
    direction: 'IN' as const,
    reason: 'Correction inventaire',
    operationKey: 'k',
  };
  it('délègue la recherche des mouvements avec le magasin et l’acteur', () => {
    service.movements('store-id', 'actor-id', { page: 2, limit: 10, search: 'PV' });
    expect(repository.movements).toHaveBeenCalledWith('store-id', 'actor-id', {
      page: 2,
      limit: 10,
      search: 'PV',
    });
  });
  it('délègue la pagination du stock avec le filtre de disponibilité', () => {
    service.searchStock('s', 'u', { page: 2, limit: 10, availability: 'RESERVED' });
    expect(repository.searchStock).toHaveBeenCalledWith('s', 'u', {
      page: 2,
      limit: 10,
      availability: 'RESERVED',
    });
  });
  it('délègue la consultation du stock du magasin', async () => {
    await service.listStoreStock('store-id', 'actor-id');
    expect(repository.listStoreStock).toHaveBeenCalledWith('store-id', 'actor-id');
  });
  it('refuse les quantités négatives', async () => {
    expect(() => service.adjust({ ...valid, quantity: '-1' })).toThrow(BadRequestException);
  });
  it('refuse plus de trois décimales', async () => {
    expect(() => service.adjust({ ...valid, quantity: '1.0001' })).toThrow(BadRequestException);
  });
  it('refuse une justification trop courte', async () => {
    expect(() => service.adjust({ ...valid, reason: 'abc' })).toThrow(BadRequestException);
  });
  it('délègue une commande valide au repository', async () => {
    await service.adjust(valid);
    expect(repository.adjust).toHaveBeenCalledWith(valid);
  });
  it('classe les stocks faibles et les ruptures par magasin', async () => {
    (repository.stockAlerts as jest.Mock).mockResolvedValueOnce({
      items: [
        { storeId: 's', productId: 'p1', sku: 'PV1', name: 'Panneau 1', unit: 'PIECE', available: '4.000' },
        { storeId: 's', productId: 'p2', sku: 'PV2', name: 'Panneau 2', unit: 'PIECE', available: '0.000' },
      ],
      pagination: { page: 1, limit: 20, total: 2, pages: 1 },
      criticalCount: 1,
    });
    const result = await service.stockAlerts('s', 'u');
    expect(result.items).toHaveLength(2);
    expect(result.items.map((item) => item.severity)).toEqual(['LOW_STOCK', 'OUT_OF_STOCK']);
    expect(result).toMatchObject({ storeId: 's', threshold: '5', criticalCount: 1 });
    expect(repository.stockAlerts).toHaveBeenCalledWith('s', 'u', '5', {});
  });
  it('refuse un seuil de stock malformé avant la lecture', async () => {
    applicationPreferences.mockResolvedValueOnce({
      timeZone: 'Africa/Dakar',
      lowStockThreshold: -1,
    });
    await expect(service.stockAlerts('s', 'u')).rejects.toBeInstanceOf(BadRequestException);
    applicationPreferences.mockResolvedValueOnce({
      timeZone: 'Africa/Dakar',
      lowStockThreshold: 1.0001,
    });
    await expect(service.stockAlerts('s', 'u')).rejects.toBeInstanceOf(BadRequestException);
  });
  it('agrège les quantités, réservations et ruptures pour le tableau de bord', async () => {
    const summary = {
      storeId: 's',
      products: 3,
      reservedProducts: 2,
      outOfStock: 1,
      totalQuantity: '15.625',
      totalReserved: '3.375',
      totalAvailable: '12.250',
    };
    (repository.stockSummary as jest.Mock).mockResolvedValueOnce(summary);
    await expect(service.stockSummary('s', 'u')).resolves.toEqual(summary);
    expect(repository.stockSummary).toHaveBeenCalledWith('s', 'u');
  });
});
