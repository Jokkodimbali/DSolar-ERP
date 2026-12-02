import { ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { STORE_REPOSITORY, StoreRepository } from './store.repository';
import { STORE_ACCESS_REPOSITORY, StoreAccessRepository } from './store-access.repository';
@Injectable()
export class StoreAccessUseCases {
  constructor(
    @Inject(STORE_REPOSITORY) private readonly stores: StoreRepository,
    @Inject(STORE_ACCESS_REPOSITORY) private readonly access: StoreAccessRepository,
  ) {}
  async getAccessible(storeId: string, userId: string) {
    const store = await this.stores.findById(storeId);
    if (!store || store.status !== 'ACTIVE') throw new NotFoundException('Magasin introuvable ou désactivé.');
    if (!(await this.access.hasAccess(userId, storeId)))
      throw new ForbiddenException('Accès à ce magasin non autorisé.');
    return store;
  }
  listVisible(userId: string) {
    return this.access.listVisible(userId);
  }
  async listForUser(userId: string) {
    return (await this.access.listVisible(userId)).filter((store) => store.status === 'ACTIVE');
  }
}
