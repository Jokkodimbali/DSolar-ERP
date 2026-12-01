import '@angular/compiler';
import { HttpClient } from '@angular/common/http';
import { Injector } from '@angular/core';
import { describe, expect, it, vi } from 'vitest';
import { Subject } from 'rxjs';
import { LedgerApi } from './ledger.api';

describe('Chargement de l’espace comptable', () => {
  it('partage la requête en cours et sert ensuite le cache sans nouvel appel HTTP', () => {
    const response = { accounts: [], periods: [], selectedPeriodId: null, overview: null };
    const request = new Subject<unknown>();
    const get = vi.fn(() => request.asObservable());
    const injector = Injector.create({
      providers: [LedgerApi, { provide: HttpClient, useValue: { get } }],
    });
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
    const response = { accounts: [], periods: [], selectedPeriodId: null, overview: null };
    const get = vi.fn(() => new Subject<unknown>().asObservable());
    const injector = Injector.create({
      providers: [LedgerApi, { provide: HttpClient, useValue: { get } }],
    });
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
});
