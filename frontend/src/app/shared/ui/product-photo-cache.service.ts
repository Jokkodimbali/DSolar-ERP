import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { catchError, map, of, shareReplay, switchMap, type Observable } from 'rxjs';
import { apiPath, isRecord } from '../../core/api/api-contract';
import { SessionService } from '../../features/auth/application/session.service';

@Injectable({ providedIn: 'root' })
export class ProductPhotoCacheService {
  private readonly http = inject(HttpClient);
  private readonly session = inject(SessionService);
  private readonly cache = new Map<string, { expiresAt: number; result: Observable<Blob | null> }>();

  load(productId: string, revision: number): Observable<Blob | null> {
    const key = [this.session.sessionVersion(), this.session.user()?.id ?? '', productId, revision].join(':');
    const cached = this.cache.get(key);
    if (cached && cached.expiresAt > Date.now()) return cached.result;

    const result = this.http.get<unknown>(apiPath('/media/products/' + productId + '/photo')).pipe(
      switchMap((metadata) => {
        if (
          !isRecord(metadata) ||
          typeof metadata['id'] !== 'string' ||
          !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(metadata['id'])
        )
          return of(null);
        return this.http.get(apiPath('/media/images/' + metadata['id']), { responseType: 'blob' });
      }),
      map((blob) =>
        blob && ['image/png', 'image/jpeg'].includes(blob.type) && blob.size <= 2 * 1024 * 1024 ? blob : null,
      ),
      catchError(() => {
        this.cache.delete(key);
        return of(null);
      }),
      shareReplay({ bufferSize: 1, refCount: false }),
    );

    // Photo references are stable between edits; the revision input forces a fresh entry after an upload.
    this.cache.set(key, { expiresAt: Date.now() + 60_000, result });
    this.prune();
    return result;
  }

  private prune(): void {
    const now = Date.now();
    for (const [key, entry] of this.cache) {
      if (entry.expiresAt <= now) this.cache.delete(key);
    }
    while (this.cache.size > 40) {
      const oldest = this.cache.keys().next().value;
      if (!oldest) break;
      this.cache.delete(oldest);
    }
  }
}
