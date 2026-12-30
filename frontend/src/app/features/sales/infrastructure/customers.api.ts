import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { forkJoin, map } from 'rxjs';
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

  /** Fiches existantes qui correspondent à une saisie refusée comme doublon, la plus sûre d’abord. */
  alreadyRegistered(input: CustomerInput) {
    const texts = [input.phone, input.email, input.taxId, input.name].filter((text) => !!text) as string[];
    return forkJoin(texts.map((text) => this.search(1, text.slice(0, 120)))).pipe(
      map((pages) => [
        ...new Map(pages.flatMap((page) => page.items).map((customer) => [customer.id, customer])).values(),
      ]),
    );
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
