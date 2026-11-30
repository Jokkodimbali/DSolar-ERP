import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { map, shareReplay, tap, type Observable } from 'rxjs';
import { apiPath } from '../../../core/api/api-contract';
import { SessionService } from '../../auth/application/session.service';
import { parseIdentity } from '../../auth/domain/auth.contract';
import {
  parseAssignment,
  parseStore,
  parseStores,
  storeId,
  type CreateStore,
  type StoreStatus,
  type UpdateStore,
} from '../domain/store.contract';

@Injectable({ providedIn: 'root' })
export class StoresApi {
  private readonly http = inject(HttpClient);
  private readonly session = inject(SessionService);
  private readonly lists = new Map<
    string,
    { expiresAt: number; result: Observable<ReturnType<typeof parseStores>> }
  >();

  list(mine = false) {
    const key = [this.session.sessionVersion(), this.session.user()?.id ?? '', mine].join(':');
    const cached = this.lists.get(key);
    if (cached && cached.expiresAt > Date.now()) return cached.result;
    const result = this.http
      .get<unknown>(apiPath(mine ? '/stores/mine' : '/stores'))
      .pipe(
        map(parseStores),
        tap({ error: () => this.lists.delete(key) }),
        shareReplay({ bufferSize: 1, refCount: false }),
      );
    this.lists.set(key, { expiresAt: Date.now() + 20_000, result });
    return result;
  }
  get(id: string) {
    return this.http.get<unknown>(this.path(id)).pipe(map(parseStore));
  }
  create(input: CreateStore) {
    return this.http.post<unknown>(apiPath('/stores'), input).pipe(
      map(parseStore),
      tap(() => this.lists.clear()),
    );
  }
  update(id: string, input: UpdateStore) {
    return this.http.patch<unknown>(this.path(id), input).pipe(
      map(parseStore),
      tap(() => this.lists.clear()),
    );
  }
  setStatus(id: string, status: StoreStatus) {
    const action = status === 'ACTIVE' ? '/activate' : '/deactivate';
    return this.http.patch<unknown>(this.path(id) + action, {}).pipe(
      map(parseStore),
      tap(() => this.lists.clear()),
    );
  }
  users() {
    return this.http.get<unknown>(apiPath('/users')).pipe(
      map((value) => {
        if (!Array.isArray(value)) throw new Error('Liste des utilisateurs invalide.');
        return value.map(parseIdentity);
      }),
    );
  }
  assign(id: string, userId: string, assigned: boolean) {
    const path = this.path(id) + '/users/' + storeId(userId);
    const result = assigned ? this.http.post<unknown>(path, {}) : this.http.delete<unknown>(path);
    return result.pipe(
      map((value) => parseAssignment(value, id, userId, assigned)),
      tap(() => this.lists.clear()),
    );
  }
  private path(id: string): string {
    return apiPath('/stores/' + storeId(id));
  }
}
