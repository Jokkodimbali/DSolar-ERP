import { inject } from '@angular/core';
import { Router, type CanActivateFn } from '@angular/router';
import { map } from 'rxjs';
import { SessionService } from './session.service';
export const authenticatedGuard: CanActivateFn = () => {
  const session = inject(SessionService);
  const router = inject(Router);
  return session
    .restore()
    .pipe(map((authenticated) => authenticated || router.createUrlTree(['/connexion'])));
};
export const guestGuard: CanActivateFn = () => {
  const session = inject(SessionService);
  const router = inject(Router);
  return session.restore().pipe(map((authenticated) => !authenticated || router.createUrlTree(['/'])));
};
export const dashboardGuard: CanActivateFn = () => {
  const session = inject(SessionService);
  const router = inject(Router);
  if (session.can('users.manage')) return true;
  if (session.can('sales.read')) return router.createUrlTree(['/tableau-de-bord/commercial']);
  return router.createUrlTree(['/acces-refuse']);
};
export const saleCreationGuard: CanActivateFn = () =>
  inject(SessionService).can('sales.manage', 'sales.read', 'products.read', 'stores.read') ||
  inject(Router).createUrlTree(['/acces-refuse']);

export const ordersReadGuard: CanActivateFn = () =>
  inject(SessionService).can('sales.read') || inject(Router).createUrlTree(['/acces-refuse']);
export const stockAlertsGuard: CanActivateFn = () =>
  inject(SessionService).can('stores.read', 'inventory.read') ||
  inject(Router).createUrlTree(['/acces-refuse']);

export const expensesGuard: CanActivateFn = () =>
  inject(SessionService).can('users.manage') || inject(Router).createUrlTree(['/acces-refuse']);

export const usersGuard: CanActivateFn = () =>
  inject(SessionService).can('users.manage') || inject(Router).createUrlTree(['/acces-refuse']);

export const settingsGuard: CanActivateFn = () => {
  const session = inject(SessionService);
  const router = inject(Router);
  const settingsPermissions = ['users.manage', 'products.manage', 'stores.manage'] as const;
  return (
    settingsPermissions.some((permission) => session.can(permission)) ||
    router.createUrlTree(['/acces-refuse'])
  );
};

export const storesSettingsGuard: CanActivateFn = () => {
  const session = inject(SessionService);
  const router = inject(Router);
  if (session.can('stores.manage'))
    return router.createUrlTree(['/parametres'], { queryParams: { section: 'stores' } });
  if (session.can('users.manage'))
    return router.createUrlTree(['/parametres'], { queryParams: { section: 'users' } });
  return session.can('stores.read') || router.createUrlTree(['/acces-refuse']);
};

export const productsGuard: CanActivateFn = () =>
  inject(SessionService).can('products.read') || inject(Router).createUrlTree(['/acces-refuse']);

export const suppliersGuard: CanActivateFn = () =>
  inject(SessionService).can('inventory.manage') || inject(Router).createUrlTree(['/acces-refuse']);

export const supplierReturnsGuard: CanActivateFn = () =>
  inject(SessionService).can('users.manage', 'inventory.manage') ||
  inject(Router).createUrlTree(['/acces-refuse']);
