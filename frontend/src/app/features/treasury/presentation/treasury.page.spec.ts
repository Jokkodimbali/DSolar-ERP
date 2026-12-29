import '@angular/compiler';
import { DestroyRef, Injector, runInInjectionContext } from '@angular/core';
import { NEVER, of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { SessionService } from '../../auth/application/session.service';
import { StoresApi } from '../../stores/infrastructure/stores.api';
import type { CashRegister } from '../domain/treasury.contract';
import { TreasuryApi } from '../infrastructure/treasury.api';
import { TreasuryPage } from './treasury.page';

const open = {
  id: 'session-1',
  registerId: 'caisse-1',
  openedAt: '2026-12-28T08:36:00.000Z',
  closedAt: null,
  opening: '250000',
  counted: null,
  expected: null,
};
const register = { id: 'caisse-1', name: 'Caisse principale', storeId: 'magasin-1', open } as CashRegister;

const setup = () => {
  const sessions = vi.fn(() => of({ items: [open], page: 1, pages: 1, total: 1 }));
  const api = new Proxy(
    { registers: () => of([register]), sessions },
    { get: (target, key): unknown => Reflect.get(target, key) ?? (() => NEVER) },
  );
  const injector = Injector.create({
    providers: [
      { provide: TreasuryApi, useValue: api },
      { provide: StoresApi, useValue: { list: () => of([{ id: 'magasin-1', name: 'Dépôt Dakar' }]) } },
      { provide: SessionService, useValue: { user: () => null, can: () => true } },
      { provide: DestroyRef, useValue: { onDestroy: () => () => undefined } },
    ],
  });
  return { page: runInInjectionContext(injector, () => new TreasuryPage()), sessions };
};

describe('TreasuryPage', () => {
  it('garde la caisse et le magasin quand le suivi est ouvert depuis la liste', () => {
    const { page } = setup();
    page.inspect(open, register);
    expect(page.register()?.name).toBe('Caisse principale');
    expect(page.selectedStoreName()).toBe('Dépôt Dakar');
  });

  it('charge les sessions de la caisse quand on revient du suivi ouvert depuis la liste', () => {
    const { page, sessions } = setup();
    page.inspect(open, register);
    page.loading.set(false);
    page.backToSessions();
    expect(page.session()).toBeNull();
    expect(sessions).toHaveBeenCalledWith('caisse-1', 1);
  });
});

describe('TreasuryPage, ouverture de caisse', () => {
  const closed = { ...register, open: null, lastCounted: '2600.00' } as CashRegister;
  const ready = () => {
    const { page } = setup();
    page.loading.set(false);
    page.stores.set([{ id: 'magasin-1', name: 'Dépôt Dakar', status: 'ACTIVE' }] as never);
    page.openSessionCreation(closed);
    return page;
  };

  it('propose le montant compté à la dernière fermeture', () => {
    const page = ready();
    expect(page.openingAmount()).toBe('2600');
    expect(page.openingDiffers(closed)).toBe(false);
    page.openingAmount.set('2600,00');
    expect(page.openingDiffers(closed)).toBe(false);
  });

  it('exige un motif pour un fond différent', () => {
    const page = ready();
    page.openingAmount.set('100');
    expect(page.openingDiffers(closed)).toBe(true);
    page.askOpen(closed, '100', 'banque');
    expect(page.confirmation()).toBeNull();
    expect(page.error()).toContain('motif');
    page.askOpen(closed, '100', 'Dépôt de 2500 FCFA en banque');
    expect(page.confirmation()).toMatchObject({
      kind: 'open',
      amount: '100',
      reason: 'Dépôt de 2500 FCFA en banque',
    });
  });
});
