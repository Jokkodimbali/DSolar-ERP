import { inject, Injectable } from '@angular/core';
import {
  BaseRouteReuseStrategy,
  type ActivatedRouteSnapshot,
  type DetachedRouteHandle,
} from '@angular/router';
import { DetachedPageCacheService } from './detached-page-cache.service';

@Injectable()
export class AuthenticatedRouteReuseStrategy extends BaseRouteReuseStrategy {
  private readonly pages = inject(DetachedPageCacheService);

  constructor() {
    super();
  }

  override shouldDetach(route: ActivatedRouteSnapshot): boolean {
    const hasComponent =
      route.routeConfig?.component !== undefined || route.routeConfig?.loadComponent !== undefined;
    const optedIn = route.pathFromRoot.some((snapshot) => snapshot.routeConfig?.data?.['reuse'] === true);
    return this.pages.isSessionActive() && hasComponent && optedIn;
  }

  override store(route: ActivatedRouteSnapshot, handle: DetachedRouteHandle | null): void {
    const key = this.key(route);
    if (handle) this.pages.store(key, handle);
    else this.pages.release(key);
  }

  override shouldAttach(route: ActivatedRouteSnapshot): boolean {
    return this.pages.isSessionActive() && this.pages.has(this.key(route));
  }

  override retrieve(route: ActivatedRouteSnapshot): DetachedRouteHandle | null {
    return this.pages.isSessionActive() ? this.pages.retrieve(this.key(route)) : null;
  }

  private key(route: ActivatedRouteSnapshot): string {
    return route.pathFromRoot
      .filter((snapshot) => snapshot.routeConfig !== null)
      .map((snapshot) => {
        const path = snapshot.routeConfig?.path ?? '';
        const params = Object.entries(snapshot.params)
          .sort(([left], [right]) => left.localeCompare(right))
          .map(([name, value]) => `${encodeURIComponent(name)}=${encodeURIComponent(String(value))}`)
          .join('&');
        return `${path}[${params}]`;
      })
      .join('>');
  }
}
