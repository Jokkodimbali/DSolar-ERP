import '@angular/compiler';
import { HttpClient } from '@angular/common/http';
import { Injector, signal } from '@angular/core';
import { describe, expect, it, vi } from 'vitest';
import { Subject } from 'rxjs';
import { SessionService } from '../../../auth/application/session.service';
import { LedgerApi } from './ledger.api';

describe('Chargement de l’espace comptable', () => {
  function setup(get: ReturnType<typeof vi.fn>) {
    const epoch = signal(0);
    const user = signal<{ id: string } | null>({ id: 'admin-a' });
    const injector = Injector.create({
      providers: [
        LedgerApi,
        { provide: HttpClient, useValue: { get } },
        {
          provide: SessionService,
          useValue: { sessionVersion: epoch.asReadonly(), user: user.asReadonly() },
        },
      ],
    });
    return { injector, epoch, user };
  }

  it('partage la requête en cours et sert ensuite le cache sans nouvel appel HTTP', () => {
    const response = {
      accounts: [],
      periods: [],
      selectedPeriodId: null,
      overview: null,
      stockOpening: {
        canImport: false,
        effectiveAt: null,
        imported: false,
        reference: null,
        importedAt: null,
        requiresOpeningBalanceReconciliation: false,
      },
    };
    const request = new Subject<unknown>();
    const get = vi.fn(() => request.asObservable());
    const { injector } = setup(get);
    const api = injector.get(LedgerApi);
    const results: unknown[] = [];

    api.workspace().subscribe((value) => results.push(value));
    api.workspace().subscribe((value) => results.push(value));
    expect(get).toHaveBeenCalledTimes(1);

    request.next(response);
    request.complete();
    api.workspace().subscribe((value) => results.push(value));

    expect(results).toHaveLength(3);
    expect(get).toHaveBeenCalledTimes(1);
    injector.destroy();
  });

  it('force une lecture serveur à la demande après le cache', () => {
    const response = {
      accounts: [],
      periods: [],
      selectedPeriodId: null,
      overview: null,
      stockOpening: {
        canImport: false,
        effectiveAt: null,
        imported: false,
        reference: null,
        importedAt: null,
        requiresOpeningBalanceReconciliation: false,
      },
    };
    const get = vi.fn(() => new Subject<unknown>().asObservable());
    const { injector } = setup(get);
    const api = injector.get(LedgerApi);

    const first = new Subject<unknown>();
    get.mockReturnValueOnce(first.asObservable());
    api.workspace().subscribe();
    first.next(response);
    first.complete();

    const refreshed = new Subject<unknown>();
    get.mockReturnValueOnce(refreshed.asObservable());
    api.workspace(undefined, true).subscribe();
    expect(get).toHaveBeenCalledTimes(2);
    refreshed.next(response);
    refreshed.complete();
    injector.destroy();
  });

  it('isole le cache entre deux sessions', () => {
    const response = {
      accounts: [],
      periods: [],
      selectedPeriodId: null,
      overview: null,
      stockOpening: {
        canImport: false,
        effectiveAt: null,
        imported: false,
        reference: null,
        importedAt: null,
        requiresOpeningBalanceReconciliation: false,
      },
    };
    const first = new Subject<unknown>();
    const get = vi.fn(() => first.asObservable());
    const { injector, epoch } = setup(get);
    const api = injector.get(LedgerApi);

    api.workspace().subscribe();
    first.next(response);
    first.complete();

    const second = new Subject<unknown>();
    get.mockReturnValueOnce(second.asObservable());
    epoch.update((value) => value + 1);
    api.workspace().subscribe();

    expect(get).toHaveBeenCalledTimes(2);
    second.next(response);
    second.complete();
    injector.destroy();
  });
});
