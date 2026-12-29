import type { ValidationPayment } from '../domain/validation-payment';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { catchError, forkJoin, map, of, switchMap, throwError } from 'rxjs';
import { apiPath } from '../../../core/api/api-contract';
import { StoresApi } from '../../stores/infrastructure/stores.api';
import { storeId } from '../../stores/domain/store.contract';
import {
  parseProforma,
  parseProformaPage,
  type ProformaAction,
  type ProformaStatus,
} from '../domain/proforma-view.contract';
import { type ProformaInput, type SaleOption } from '../domain/proforma.contract';
import { isRecord } from '../../../core/api/api-contract';
import { CustomersApi } from './customers.api';
import { ProductsApi } from '../../products/infrastructure/products.api';
import { emptyFilters } from '../../products/domain/product.contract';
import type { Proforma } from '../domain/proforma-view.contract';
import { isSection, type Section } from '../domain/sale-sections';
import { splitInstallation } from '../domain/installation.contract';
import { matchesProforma, type PendingProforma } from '../domain/pending-proforma.contract';
import { parseConvertedOrder, parseLinkedOrder } from '../domain/proforma-conversion.contract';

@Injectable({ providedIn: 'root' })
export class ProformaApi {
  private readonly http = inject(HttpClient);
  private readonly stores = inject(StoresApi);
  private readonly customers = inject(CustomersApi);
  private readonly products = inject(ProductsApi);

  customerOptions(page: number, search: string) {
    return this.customers
      .search(page, search)
      .pipe(map((result) => ({ ...result, items: result.items.map(({ id, name }) => ({ id, name })) })));
  }

  productOptions(page: number, search = '', section: Section | null = null) {
    return this.products.search(page, { ...emptyFilters, active: 'true', search }, section).pipe(
      map((result) => ({
        ...result,
        items: result.items.filter((item) => item.active).map(({ id, name, sku }) => ({ id, name, sku })),
      })),
    );
  }

  commercialOptions(productIds: string[], storeIds: string[]) {
    return this.http.post<unknown>(apiPath('/products/commercial-options'), { productIds, storeIds }).pipe(
      map((value) => {
        if (!Array.isArray(value)) throw new Error('Informations commerciales des produits invalides.');
        return value.map((row): SaleOption => {
          if (
            !isRecord(row) ||
            typeof row['name'] !== 'string' ||
            typeof row['sku'] !== 'string' ||
            typeof row['unit'] !== 'string' ||
            (row['salePrice'] !== null && typeof row['salePrice'] !== 'string') ||
            (row['taxRate'] !== null && typeof row['taxRate'] !== 'string') ||
            !Array.isArray(row['stocks'])
          )
            throw new Error('Informations commerciales des produits invalides.');
          return {
            id: storeId(row['id']),
            name: row['name'],
            sku: row['sku'],
            unit: row['unit'],
            salePrice: row['salePrice'],
            taxRate: row['taxRate'],
            family: isSection(row['family']) ? row['family'] : null,
            stocks: row['stocks'].map((stock) => {
              if (
                !isRecord(stock) ||
                typeof stock['storeName'] !== 'string' ||
                typeof stock['available'] !== 'string'
              )
                throw new Error('Stock par magasin invalide.');
              return {
                storeId: storeId(stock['storeId']),
                storeName: stock['storeName'],
                available: stock['available'],
              };
            }),
          };
        });
      }),
    );
  }

  options(item: Proforma | null = null) {
    const ids = [...new Set(item?.lines.map((line) => line.productId) ?? [])];
    return forkJoin({
      customers: this.customerOptions(1, ''),
      products: this.productOptions(1, ''),
      stores: this.stores.list(true),
      selectedCustomer: item
        ? this.customers.get(item.customerId).pipe(map(({ id, name }) => ({ id, name })))
        : of(null),
      selectedProducts: ids.length
        ? forkJoin(ids.map((id) => this.products.get(id))).pipe(
            map((products) =>
              products.filter((product) => product.active).map(({ id, name, sku }) => ({ id, name, sku })),
            ),
          )
        : of([]),
    });
  }

  editingCatalogOptions() {
    return forkJoin({
      products: this.productOptions(1, ''),
      stores: this.stores.list(true),
    });
  }

  editingDocumentOptions(item: Proforma) {
    const { goods } = splitInstallation(item.lines);
    const ids = [...new Set(goods.map((line) => line.productId))];
    const storeIds = [...new Set(goods.map((line) => line.storeId))];
    return forkJoin({
      customer: this.customers.get(item.customerId),
      selectedProducts: this.commercialOptions(ids, storeIds).pipe(
        catchError(() =>
          forkJoin(ids.map((id) => this.products.get(id))).pipe(
            map((products) =>
              products
                .filter((product) => product.active)
                .map(({ id, name, sku }): SaleOption => ({ id, name, sku })),
            ),
          ),
        ),
      ),
    });
  }

  search(page: number, search: string, status: ProformaStatus | '') {
    return this.http
      .get<unknown>(apiPath('/proformas/search'), {
        params: { page, limit: 10, search, ...(status ? { status } : {}) },
      })
      .pipe(map(parseProformaPage));
  }

  get(id: string) {
    return this.http.get<unknown>(apiPath('/proformas/' + storeId(id))).pipe(map(parseProforma));
  }

  action(id: string, action: ProformaAction) {
    return this.http
      .post<unknown>(apiPath('/proformas/' + storeId(id) + '/' + action), {})
      .pipe(switchMap(() => this.get(id)));
  }

  linkedOrder(source: Proforma) {
    return this.http
      .get<unknown>(apiPath('/sales-orders/search'), {
        params: { page: 1, limit: 2, proformaId: storeId(source.id) },
      })
      .pipe(map((value) => parseLinkedOrder(value, source)));
  }

  convert(source: Proforma) {
    return this.linkedOrder(source).pipe(
      switchMap((existing) => {
        if (existing) return of(existing);
        return this.http.post<unknown>(apiPath('/sales-orders/from-proforma/' + storeId(source.id)), {}).pipe(
          map((value) => parseConvertedOrder(value, source)),
          catchError((error: unknown) => {
            if (!(error instanceof HttpErrorResponse) || ![0, 409].includes(error.status))
              return throwError(() => error);
            return this.linkedOrder(source).pipe(
              map((order) => {
                if (!order) throw error;
                return order;
              }),
            );
          }),
        );
      }),
    );
  }

  /** Accepte le devis, crée la commande et réserve le stock : tout ou rien, côté serveur. */
  validate(source: Proforma, payment?: ValidationPayment) {
    return this.http
      .post<unknown>(apiPath('/sales-orders/validate-proforma/' + storeId(source.id)), {
        ...payment,
        seenLineIds: source.lines.map((line) => line.id),
      })
      .pipe(map((value) => parseConvertedOrder(value, { ...source, status: 'ACCEPTED' })));
  }

  create(input: PendingProforma) {
    return this.search(1, input.number, '').pipe(
      switchMap((page) => {
        const matches = page.items.filter((item) => item.number === input.number);
        if (page.pages > 1 || matches.length > 1)
          throw new Error('Recherche de la référence ambiguë. Vérifiez le devis existant.');
        const existing = matches[0];
        if (existing) return this.get(existing.id);
        return this.http.post<unknown>(apiPath('/proformas'), input).pipe(map(parseProforma));
      }),
      map((item) => {
        if (!matchesProforma(item, input))
          throw new Error('Le devis enregistré ne correspond pas à la demande en attente.');
        return item;
      }),
    );
  }

  /** `source` est la version affichée : le serveur refuse d’écraser celle d’un collègue. */
  update(source: Proforma, input: ProformaInput & { number?: string }) {
    const id = source.id;
    const seenLineIds = source.lines.map((line) => line.id);
    return this.http.put<unknown>(apiPath('/proformas/' + storeId(id)), { ...input, seenLineIds }).pipe(
      map(parseProforma),
      map((item) => {
        if (
          item.id !== id ||
          item.status !== 'DRAFT' ||
          !matchesProforma(item, { ...input, number: input.number ?? item.number })
        )
          throw new Error('Modification du devis non vérifiée.');
        return item;
      }),
    );
  }
}
