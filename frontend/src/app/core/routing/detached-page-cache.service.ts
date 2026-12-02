import { Injectable } from '@angular/core';
import { destroyDetachedRouteHandle, type DetachedRouteHandle } from '@angular/router';

interface CachedPage {
  readonly handle: DetachedRouteHandle;
  readonly expiresAt: number;
}

@Injectable({ providedIn: 'root' })
export class DetachedPageCacheService {
  private static readonly maxPages = 40;
  private static readonly lifetimeMs = 2 * 60 * 1000;
  private readonly pages = new Map<string, CachedPage>();
  private sessionActive = false;

  isSessionActive(): boolean {
    return this.sessionActive;
  }

  setSessionActive(active: boolean): void {
    if (!active) this.clear();
    this.sessionActive = active;
  }

  store(key: string, handle: DetachedRouteHandle): void {
    if (!this.sessionActive) {
      destroyDetachedRouteHandle(handle);
      return;
    }

    this.delete(key);
    this.pages.set(key, { handle, expiresAt: Date.now() + DetachedPageCacheService.lifetimeMs });
    this.evictOverflow();
  }

  remove(key: string): void {
    this.delete(key);
  }

  has(key: string): boolean {
    const page = this.pages.get(key);
    if (!page) return false;
    if (page.expiresAt <= Date.now()) {
      this.delete(key);
      return false;
    }

    this.pages.delete(key);
    this.pages.set(key, page);
    return true;
  }

  retrieve(key: string): DetachedRouteHandle | null {
    // Angular asks for the same handle while building and then activating the
    // router state. The router removes it with store(route, null) after attach.
    if (!this.has(key)) return null;
    return this.pages.get(key)?.handle ?? null;
  }

  release(key: string): void {
    // The router calls store(route, null) immediately after retrieve when it
    // attaches a cached view. Ownership has moved to the router, so do not
    // destroy the handle here.
    this.pages.delete(key);
  }

  clear(): void {
    for (const page of this.pages.values()) destroyDetachedRouteHandle(page.handle);
    this.pages.clear();
  }

  private delete(key: string): void {
    const page = this.pages.get(key);
    if (!page) return;
    this.pages.delete(key);
    destroyDetachedRouteHandle(page.handle);
  }

  private evictOverflow(): void {
    while (this.pages.size > DetachedPageCacheService.maxPages) {
      const oldest = this.pages.keys().next().value;
      if (oldest === undefined) return;
      this.delete(oldest);
    }
  }
}
