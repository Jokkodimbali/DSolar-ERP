import '@angular/compiler';
import type { DetachedRouteHandle } from '@angular/router';
import { describe, expect, it } from 'vitest';
import { DetachedPageCacheService } from './detached-page-cache.service';

describe('DetachedPageCacheService', () => {
  it('keeps a detached handle available for the router state and activation passes', () => {
    const cache = new DetachedPageCacheService();
    const handle = {} as DetachedRouteHandle;
    cache.setSessionActive(true);

    cache.store('page', handle);

    expect(cache.has('page')).toBe(true);
    expect(cache.retrieve('page')).toBe(handle);
    expect(cache.retrieve('page')).toBe(handle);
    expect(cache.has('page')).toBe(true);
  });
});
