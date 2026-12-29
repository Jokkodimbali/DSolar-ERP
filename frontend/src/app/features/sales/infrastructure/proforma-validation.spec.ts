import '@angular/compiler';
import { HttpClient } from '@angular/common/http';
import { Injector } from '@angular/core';
import { firstValueFrom, of } from 'rxjs';
import { describe, expect, it } from 'vitest';
import { ProductsApi } from '../../products/infrastructure/products.api';
import { StoresApi } from '../../stores/infrastructure/stores.api';
import { canValidateProforma, parseProforma, type ProformaStatus } from '../domain/proforma-view.contract';
import { CustomersApi } from './customers.api';
import { ProformaApi } from './proforma.api';

const id = 'c31ac59c-8148-4664-8745-496a9618f202';
const orderId = 'c31ac59c-8148-4664-8745-496a9618f203';
const line = {
  id,
  productId: id,
  storeId: id,
  quantity: '2',
  unitPrice: '1000',
  discount: '0',
  taxRate: '18',
  lineTotal: '2360',
};
const quote = (status: ProformaStatus, expiresAt: string | null = null) => ({
  id,
  customerId: id,
  number: 'PF-TEST1',
  status,
  total: '2360',
  createdAt: '2026-11-26T00:00:00Z',
  issuedAt: status === 'DRAFT' ? null : '2026-11-26T00:00:00Z',
  expiresAt,
  lines: [{ ...line, proformaId: id }],
});
const order = {
  id: orderId,
  number: 'CMD-1',
  customerId: id,
  proformaId: id,
  total: '2360',
  lines: [{ ...line, orderId }],
};

function setup() {
  const calls: string[] = [];
  const bodies: unknown[] = [];
  const http = {
    post: (url: string, body: unknown) => {
      bodies.push(body);
      calls.push(url.slice(url.indexOf('/sales-orders')));
      return of(order);
    },
  };
  const api = Injector.create({
    providers: [
      { provide: ProformaApi },
      { provide: HttpClient, useValue: http },
      { provide: StoresApi, useValue: {} },
      { provide: CustomersApi, useValue: {} },
      { provide: ProductsApi, useValue: {} },
    ],
  }).get(ProformaApi);
  return { api, calls, bodies };
}

describe('Validation d’un devis en une seule action', () => {
  it.each(['DRAFT', 'ISSUED', 'ACCEPTED'] as const)('envoie une seule demande depuis %s', async (status) => {
    const { api, calls } = setup();
    const result = await firstValueFrom(api.validate(parseProforma(quote(status))));
    expect(result).toEqual({ id: orderId, number: 'CMD-1' });
    expect(calls).toEqual(['/sales-orders/validate-proforma/' + id]);
  });

  it('indique la version du devis affichée au vendeur', async () => {
    const { api, bodies } = setup();
    await firstValueFrom(api.validate(parseProforma(quote('DRAFT')), { mode: 'FULL', method: 'CASH' }));
    expect(bodies).toEqual([{ mode: 'FULL', method: 'CASH', seenLineIds: [id] }]);
  });

  it('n’est pas proposée pour un devis annulé, expiré ou dépassé', () => {
    const past = '2026-01-01T00:00:00Z';
    expect(canValidateProforma(parseProforma(quote('DRAFT')))).toBe(true);
    expect(canValidateProforma(parseProforma(quote('ACCEPTED', past)))).toBe(true);
    expect(canValidateProforma(parseProforma(quote('DRAFT', past)))).toBe(false);
    expect(canValidateProforma(parseProforma(quote('ISSUED', past)))).toBe(false);
    expect(canValidateProforma(parseProforma(quote('CANCELLED')))).toBe(false);
    expect(canValidateProforma(parseProforma(quote('EXPIRED')))).toBe(false);
  });
});
