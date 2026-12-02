import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { StoreAccessUseCases } from './store-access.use-cases';
import { StoreRepository } from './store.repository';
import { StoreAccessRepository } from './store-access.repository';
describe('StoreAccessUseCases', () => {
  const store = {
    id: 's',
    code: 'M1',
    name: 'Magasin',
    address: null,
    status: 'ACTIVE' as const,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
  let stores: jest.Mocked<StoreRepository>;
  let access: jest.Mocked<StoreAccessRepository>;
  let service: StoreAccessUseCases;
  beforeEach(() => {
    stores = {
      findAll: jest.fn(),
      findById: jest.fn(),
      findByCode: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      setStatus: jest.fn(),
    };
    access = {
      hasAccess: jest.fn(),
      listVisible: jest.fn(),
    };
    service = new StoreAccessUseCases(stores, access);
  });
  it('refuse la lecture d’un magasin inconnu ou inactif', async () => {
    stores.findById.mockResolvedValue(null);
    await expect(service.getAccessible('s', 'u')).rejects.toBeInstanceOf(NotFoundException);
    stores.findById.mockResolvedValue({ ...store, status: 'INACTIVE' });
    await expect(service.getAccessible('s', 'u')).rejects.toBeInstanceOf(NotFoundException);
  });
  it('ne donne accès au détail qu’à un utilisateur affecté', async () => {
    stores.findById.mockResolvedValue(store);
    access.hasAccess.mockResolvedValue(false);
    await expect(service.getAccessible('s', 'u')).rejects.toBeInstanceOf(ForbiddenException);
    access.hasAccess.mockResolvedValue(true);
    await expect(service.getAccessible('s', 'u')).resolves.toEqual(store);
    expect(access.hasAccess).toHaveBeenCalledWith('u', 's');
  });
  it('retourne les magasins actifs visibles pour la session, y compris ceux de l’administrateur', async () => {
    access.listVisible.mockResolvedValue([
      store,
      { ...store, id: 's2', status: 'INACTIVE' },
      { ...store, id: 's3' },
    ]);
    await expect(service.listForUser('u')).resolves.toEqual([store, { ...store, id: 's3' }]);
    expect(access.listVisible).toHaveBeenCalledWith('u');
  });
});
