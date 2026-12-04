import '@angular/compiler';
import { HttpClient } from '@angular/common/http';
import { Injector } from '@angular/core';
import { describe, expect, it, vi } from 'vitest';
import { of } from 'rxjs';
import { StoresApi } from '../../stores/infrastructure/stores.api';
import { DashboardOperationsApi } from './dashboard-operations.api';

describe('Commandes récentes du tableau de bord', () => {
  it('transmet la réponse au parseur sans lui passer l’index RxJS', () => {
    const response = {
      items: [
        {
          id: 'c31ac59c-8148-4664-8745-496a9618f202',
          number: 'CMD-01',
          customer: { name: 'Client CI' },
          total: '1250.00',
          status: 'CONFIRMED',
          paymentStatus: 'UNPAID',
          createdAt: '2026-12-04T12:00:00.000Z',
        },
      ],
    };
    const get = vi.fn(() => of(response));
    const injector = Injector.create({
      providers: [
        DashboardOperationsApi,
        { provide: HttpClient, useValue: { get } },
        { provide: StoresApi, useValue: {} },
      ],
    });
    const api = injector.get(DashboardOperationsApi);
    let result: unknown;

    api.orders().subscribe((orders) => (result = orders));

    expect(result).toMatchObject([{ number: 'CMD-01', customerName: 'Client CI', total: '1 250,00 FCFA' }]);
    injector.destroy();
  });
});
