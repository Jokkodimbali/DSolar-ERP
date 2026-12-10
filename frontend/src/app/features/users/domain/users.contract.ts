import { isRecord } from '../../../core/api/api-contract';
import { storeId } from '../../stores/domain/store.contract';

const ROLES = ['ADMIN', 'MAGASINIER', 'COMMERCIAL'] as const;
export type UserRole = (typeof ROLES)[number];
export const ROLE_LABELS: Readonly<Record<UserRole, string>> = {
  ADMIN: 'Super administrateur',
  MAGASINIER: 'Magasinier',
  COMMERCIAL: 'Commercial',
};
const isRole = (value: unknown): value is UserRole => (ROLES as readonly unknown[]).includes(value);
export interface ManagedUser {
  readonly id: string;
  readonly email: string;
  readonly nomComplet: string;
  readonly magasinsAutorises: readonly string[];
  readonly status: 'ACTIVE' | 'DISABLED';
  readonly role: UserRole;
}

export interface UserAccess {
  readonly roleCodes: readonly UserRole[];
  readonly storeIds: readonly string[];
}

export function parseUsers(value: unknown): ManagedUser[] {
  if (!Array.isArray(value)) throw new Error('Liste des utilisateurs invalide.');
  return value.map((raw: unknown) => {
    if (
      !isRecord(raw) ||
      typeof raw['id'] !== 'string' ||
      typeof raw['email'] !== 'string' ||
      typeof raw['nomComplet'] !== 'string' ||
      !Array.isArray(raw['magasinsAutorises']) ||
      (raw['status'] !== 'ACTIVE' && raw['status'] !== 'DISABLED') ||
      !Array.isArray(raw['roleCodes']) ||
      raw['roleCodes'].length !== 1
    )
      throw new Error('Statut ou rôle utilisateur invalide.');
    const role: unknown = raw['roleCodes'][0];
    if (!isRole(role)) throw new Error('Rôle utilisateur invalide.');
    return {
      id: storeId(raw['id']),
      email: raw['email'],
      nomComplet: raw['nomComplet'],
      magasinsAutorises: raw['magasinsAutorises'].map(storeId),
      status: raw['status'],
      role,
    };
  });
}

export function accessInput(role: UserRole, stores: readonly string[]): UserAccess {
  if (!isRole(role)) throw new Error('Rôle invalide.');
  return { roleCodes: [role], storeIds: [...new Set(stores.map(storeId))] };
}
