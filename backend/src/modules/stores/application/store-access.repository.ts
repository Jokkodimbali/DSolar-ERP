import { Store } from '../domain/store';

export const STORE_ACCESS_REPOSITORY = Symbol('STORE_ACCESS_REPOSITORY');
export interface StoreAccessRepository {
  hasAccess(userId: string, storeId: string): Promise<boolean>;
  listVisible(userId: string): Promise<Store[]>;
}
