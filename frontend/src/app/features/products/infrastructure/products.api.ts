import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { map, shareReplay, tap, type Observable } from 'rxjs';
import { apiPath } from '../../../core/api/api-contract';
import { storeId } from '../../stores/domain/store.contract';
import { SessionService } from '../../auth/application/session.service';
import {
  parseProduct,
  parseProductPage,
  parsePrices,
  parseReferences,
  type ProductInput,
  type ProductFilters,
  type ReferenceKind,
} from '../domain/product.contract';
import type { ProductFamilyKey } from '../domain/product-family';

@Injectable({ providedIn: 'root' })
export class ProductsApi {
  private readonly http = inject(HttpClient);
  private readonly session = inject(SessionService);
  private readonly referenceCache = new Map<
    string,
    { expiresAt: number; result: Observable<ReturnType<typeof parseReferences>> }
  >();
  private path(id: string) {
    return apiPath('/products/' + storeId(id));
  }

  search(page: number, filters: ProductFilters, family?: Exclude<ProductFamilyKey, 'all'> | null) {
    let params = new HttpParams().set('page', page).set('limit', 10);
    if (family) params = params.set('family', family);
    for (const [key, value] of Object.entries(filters)) {
      if (typeof value === 'string' && value) params = params.set(key, value);
    }
    return this.http.get<unknown>(apiPath('/products/search'), { params }).pipe(map(parseProductPage));
  }

  get(id: string) {
    return this.http.get<unknown>(this.path(id)).pipe(map(parseProduct));
  }

  create(input: ProductInput) {
    return this.http.post<unknown>(apiPath('/products'), input).pipe(map(parseProduct));
  }

  update(id: string, input: ProductInput) {
    return this.http.patch<unknown>(this.path(id), input).pipe(map(parseProduct));
  }

  status(id: string, active: boolean) {
    return this.http
      .patch<unknown>(this.path(id) + (active ? '/activate' : '/deactivate'), {})
      .pipe(map(parseProduct));
  }

  references(kind: ReferenceKind) {
    const key = [this.session.sessionVersion(), this.session.user()?.id ?? '', kind].join(':');
    const cached = this.referenceCache.get(key);
    if (cached && cached.expiresAt > Date.now()) return cached.result;
    const result = this.http.get<unknown>(apiPath('/' + kind)).pipe(
      map((value) => parseReferences(value, kind)),
      tap({ error: () => this.referenceCache.delete(key) }),
      shareReplay({ bufferSize: 1, refCount: false }),
    );
    this.referenceCache.set(key, { expiresAt: Date.now() + 30_000, result });
    return result;
  }

  createReference(
    kind: ReferenceKind,
    input: { name: string; code?: string; parentId?: string; rate?: string; legalBasis?: string },
  ) {
    return this.http.post<unknown>(apiPath('/' + kind), input).pipe(
      map((value) => parseReferences([value], kind)),
      tap(() => this.invalidateReferences(kind)),
    );
  }

  renameReference(kind: ReferenceKind, id: string, name: string) {
    return this.http.patch<unknown>(apiPath('/' + kind + '/' + storeId(id)), { name }).pipe(
      map((value) => parseReferences([value], kind)),
      tap(() => this.invalidateReferences(kind)),
    );
  }

  deleteReference(kind: 'categories' | 'brands', id: string) {
    return this.http
      .delete<unknown>(apiPath('/' + kind + '/' + storeId(id)))
      .pipe(tap(() => this.invalidateReferences(kind)));
  }

  private invalidateReferences(kind: ReferenceKind): void {
    const suffix = ':' + kind;
    for (const key of this.referenceCache.keys()) {
      if (key.endsWith(suffix)) this.referenceCache.delete(key);
    }
  }

  prices(id: string) {
    return this.http.get<unknown>(this.path(id) + '/prices').pipe(map(parsePrices));
  }

  setPrice(id: string, salePrice: string, purchasePrice?: string) {
    return this.http
      .post<unknown>(this.path(id) + '/prices', {
        salePrice,
        ...(purchasePrice === undefined ? {} : { purchasePrice }),
      })
      .pipe(map((value) => parsePrices([value])));
  }

  upload(id: string, file: File) {
    const body = new FormData();
    body.append('file', file);
    return this.http.post<unknown>(apiPath('/media/products/' + storeId(id) + '/photo'), body);
  }

  uploadSheet(id: string, file: File) {
    const body = new FormData();
    body.append('file', file);
    return this.http.post<{ id: string }>(apiPath('/media/products/' + storeId(id) + '/sheet'), body);
  }

  /** Identifiant du dernier document PDF du produit, ou `null` s'il n'en a pas. */
  sheet(id: string) {
    return this.http
      .get<{ id: string } | null>(apiPath('/media/products/' + storeId(id) + '/sheet'))
      .pipe(map((sheet) => sheet?.id ?? null));
  }

  sheetFile(sheetId: string) {
    return this.http.get(apiPath('/media/images/' + storeId(sheetId)), { responseType: 'blob' });
  }
}
