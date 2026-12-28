import { type SessionService } from '../features/auth/application/session.service';

/** `can` exige toutes les permissions citées : ici une seule suffit. */
export function showsOperations(session: Pick<SessionService, 'can'>): boolean {
  return (['sales.read', 'products.read', 'stores.read', 'inventory.read', 'users.manage'] as const).some(
    (permission) => session.can(permission),
  );
}
