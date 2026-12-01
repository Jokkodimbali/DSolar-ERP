import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { finalize, map, of, shareReplay, tap } from 'rxjs';
import type { Observable } from 'rxjs';
import { apiPath } from '../../../../core/api/api-contract';
import { storeId } from '../../../stores/domain/store.contract';
import { parseEntries, parseWorkspace } from '../domain/ledger.contract';

@Injectable({ providedIn: 'root' })
export class LedgerApi {
  private readonly http = inject(HttpClient);
  private readonly base = apiPath('/accounting');
  private readonly workspaceCache = new Map<
    string,
    { expiresAt: number; value: ReturnType<typeof parseWorkspace> }
  >();
  private readonly workspaceRequests = new Map<string, Observable<ReturnType<typeof parseWorkspace>>>();

  workspace(periodId?: string, refresh = false) {
    const key = periodId ?? 'current';
    const cached = this.workspaceCache.get(key);
    if (!refresh && cached && cached.expiresAt > Date.now()) return of(cached.value);
    const inFlight = this.workspaceRequests.get(key);
    if (inFlight) return inFlight;

    let params: { periodId?: string } | undefined;
    if (periodId) params = { periodId: storeId(periodId) };
    const request = this.http.get<unknown>(this.base + '/workspace', params ? { params } : {}).pipe(
      map(parseWorkspace),
      tap((value) => {
        const cachedValue = { value, expiresAt: Date.now() + 15_000 };
        this.workspaceCache.set(key, cachedValue);
        if (value.selectedPeriodId) this.workspaceCache.set(value.selectedPeriodId, cachedValue);
      }),
      finalize(() => this.workspaceRequests.delete(key)),
      shareReplay({ bufferSize: 1, refCount: false }),
    );
    this.workspaceRequests.set(key, request);
    return request;
  }

  private period(id: string) {
    return this.base + '/periods/' + storeId(id);
  }

  entries(id: string, accountId?: string, cursor?: string) {
    const params: Record<string, string> = {};
    if (accountId) params['accountId'] = storeId(accountId);
    if (cursor) params['cursor'] = storeId(cursor);
    return this.http
      .get<unknown>(this.period(id) + '/entries', { params })
      .pipe(map((value) => parseEntries(value, id)));
  }

  export(id: string, format: 'pdf' | 'xlsx') {
    if (format !== 'pdf' && format !== 'xlsx') throw new Error('Format de document non autorisé.');
    const expectedType =
      format === 'pdf'
        ? 'application/pdf'
        : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    return this.http.get(this.period(id) + '/export/' + format, { responseType: 'blob' }).pipe(
      map((blob) => {
        if (!blob.type.toLowerCase().startsWith(expectedType)) {
          throw new Error('Le document comptable téléchargé est invalide.');
        }
        return blob;
      }),
    );
  }
}
