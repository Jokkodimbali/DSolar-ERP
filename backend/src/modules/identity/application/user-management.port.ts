import { PublicIdentity } from '../domain/identity.types';
export const USER_MANAGEMENT_REPOSITORY = Symbol('USER_MANAGEMENT_REPOSITORY');
export interface CreateUserRecord {
  email: string;
  fullName: string;
  passwordHash: string;
  roleCodes: string[];
  storeIds: string[];
}
export interface ManagedUser {
  id: string;
  email: string;
  nomComplet: string;
  magasinsAutorises: string[];
  status: 'ACTIVE' | 'DISABLED';
  roleCodes: string[];
}
export interface PasswordResetTarget {
  email: string;
  fullName: string;
  passwordHash: string;
  status: 'ACTIVE' | 'DISABLED';
}
export interface UserManagementRepository {
  list(): Promise<ManagedUser[]>;
  create(input: CreateUserRecord, actorId?: string): Promise<PublicIdentity>;
  passwordResetTarget(id: string): Promise<PasswordResetTarget | null>;
  resetPassword(id: string, passwordHash: string, actorId: string): Promise<'updated' | 'not_found' | 'disabled'>;
  disableUnlessLastAdmin(id: string, actorId?: string): Promise<'disabled' | 'not_found' | 'last_admin'>;
  enable(id: string, actorId?: string): Promise<'enabled' | 'not_found'>;
  replaceAccessUnlessLastAdmin(
    id: string,
    roleCodes: string[],
    storeIds: string[],
    actorId?: string,
  ): Promise<PublicIdentity | 'last_admin' | null>;
  rolesExist(codes: string[]): Promise<boolean>;
  activeStoresExist(ids: string[]): Promise<boolean>;
  emailExists(email: string): Promise<boolean>;
}
