import '@angular/compiler';
import { HttpClient } from '@angular/common/http';
import { Injector } from '@angular/core';
import { firstValueFrom, of } from 'rxjs';
import { describe, expect, it } from 'vitest';
import { UNASSIGNED } from '../domain/customer.contract';
import { CustomersApi } from './customers.api';

const awa = 'c31ac59c-8148-4664-8745-496a9618f202';

async function params(owner?: string) {
  let sent: Record<string, unknown> = {};
  const http = {
    get: (_url: string, options: { params: Record<string, unknown> }) => {
      sent = options.params;
      return of({ items: [], total: 0, page: 1, limit: 10, pages: 0 });
    },
  };
  const api = Injector.create({
    providers: [{ provide: HttpClient, useValue: http }, { provide: CustomersApi }],
  }).get(CustomersApi);
  await firstValueFrom(api.search(1, 'Ferme', owner)).catch(() => undefined);
  return sent;
}

describe('Clients déjà enregistrés', () => {
  it('retrouve la fiche par chaque coordonnée saisie, sans la répéter', async () => {
    const row = (id: string, name: string) => ({
      id,
      name,
      taxId: null,
      phone: '77 123 45 67',
      email: null,
      address: null,
      createdAt: '2026-12-29T00:00:00Z',
    });
    const known = row(awa, 'Ferme Awa');
    const namesake = row('c31ac59c-8148-4664-8745-496a9618f203', 'Ferme');
    const searches: unknown[] = [];
    const http = {
      get: (_url: string, options: { params: Record<string, unknown> }) => {
        searches.push(options.params['search']);
        const items = options.params['search'] === 'Ferme' ? [known, namesake] : [known];
        return of({ items, pagination: { total: items.length, page: 1, limit: 10, pages: 1 } });
      },
    };
    const api = Injector.create({
      providers: [{ provide: HttpClient, useValue: http }, { provide: CustomersApi }],
    }).get(CustomersApi);
    const found = await firstValueFrom(
      api.alreadyRegistered({
        name: 'Ferme',
        phone: '771234567',
        email: null,
        taxId: null,
        address: 'Thiès',
      }),
    );
    expect(searches).toEqual(['771234567', 'Ferme']);
    expect(found.map((customer) => customer.name)).toEqual(['Ferme Awa', 'Ferme']);
  });
});

describe('Recherche de clients', () => {
  it('filtre par commercial, ou sur les clients à attribuer', async () => {
    expect(await params()).toEqual({ page: 1, limit: 10, search: 'Ferme' });
    expect(await params(awa)).toEqual({ page: 1, limit: 10, search: 'Ferme', commercialId: awa });
    expect(await params(UNASSIGNED)).toEqual({ page: 1, limit: 10, search: 'Ferme', status: 'UNASSIGNED' });
  });
});
