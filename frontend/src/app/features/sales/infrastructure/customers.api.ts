import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { map } from 'rxjs';
import { apiPath } from '../../../core/api/api-contract';
import { storeId } from '../../stores/domain/store.contract';
import {
  UNASSIGNED,
  parseCustomer,
  parseCustomerPage,
  type CustomerInput,
} from '../domain/customer.contract';

@Injectable({ providedIn: 'root' })
export class CustomersApi {
  private readonly http = inject(HttpClient);

  /** `owner` : identifiant d’un commercial, ou `UNASSIGNED` pour les clients à attribuer. */
  search(page: number, search: string, owner = '') {
    const filter: Record<string, string> =
      owner === UNASSIGNED ? { status: 'UNASSIGNED' } : owner ? { commercialId: storeId(owner) } : {};
    return this.http
      .get<unknown>(apiPath('/customers/search'), {
        params: { page, limit: 10, search, ...filter },
      })
      .pipe(map(parseCustomerPage));
  }

  get(id: string) {
    return this.http.get<unknown>(apiPath('/customers/' + storeId(id))).pipe(map(parseCustomer));
  }

  create(input: CustomerInput, operationKey: string) {
    return this.http
      .post<unknown>(apiPath('/customers'), { ...input, operationKey })
      .pipe(map(parseCustomer));
  }

  update(id: string, input: CustomerInput) {
    return this.http.patch<unknown>(apiPath('/customers/' + storeId(id)), input).pipe(map(parseCustomer));
  }
}
