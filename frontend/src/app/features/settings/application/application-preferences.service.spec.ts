import '@angular/compiler';
import { Injector } from '@angular/core';
import { firstValueFrom, of, Subject } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { blankCompany, type ApplicationPreferences } from '../domain/company.contract';
import { CompanySettingsApi } from '../infrastructure/company-settings.api';
import { ApplicationPreferencesService } from './application-preferences.service';

describe('Préférences globales de l’application', () => {
  it('n’indique leur disponibilité qu’après la réponse partagée du serveur', async () => {
    const response = new Subject<ApplicationPreferences>();
    const api = { applicationPreferences: vi.fn(() => response.asObservable()) };
    const injector = Injector.create({
      providers: [
        { provide: CompanySettingsApi, useValue: api },
        {
          provide: ApplicationPreferencesService,
          useFactory: () => new ApplicationPreferencesService(),
        },
      ],
    });
    const service = injector.get(ApplicationPreferencesService);
    const loaded = firstValueFrom(service.ensureLoaded());

    expect(service.ready()).toBe(false);
    expect(api.applicationPreferences).toHaveBeenCalledTimes(1);

    const preferences: ApplicationPreferences = {
      timeZone: 'Africa/Dakar',
      lowStockThreshold: 5,
      notificationsEnabled: true,
    };
    response.next(preferences);
    response.complete();

    await expect(loaded).resolves.toEqual(preferences);
    expect(service.current()).toEqual(preferences);
    expect(service.ready()).toBe(true);
    expect(api.applicationPreferences).toHaveBeenCalledTimes(1);
    injector.destroy();
  });

  it('recharge les changements serveur après une minute sans dupliquer une lecture récente', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-02T12:00:00.000Z'));
    const first: ApplicationPreferences = {
      timeZone: 'Africa/Dakar',
      lowStockThreshold: 5,
      notificationsEnabled: true,
    };
    const updated: ApplicationPreferences = {
      timeZone: 'Europe/Paris',
      lowStockThreshold: 8,
      notificationsEnabled: false,
    };
    const api = {
      applicationPreferences: vi.fn().mockReturnValueOnce(of(first)).mockReturnValueOnce(of(updated)),
    };
    const injector = Injector.create({
      providers: [
        { provide: CompanySettingsApi, useValue: api },
        {
          provide: ApplicationPreferencesService,
          useFactory: () => new ApplicationPreferencesService(),
        },
      ],
    });
    const service = injector.get(ApplicationPreferencesService);

    try {
      await firstValueFrom(service.ensureLoaded());
      await firstValueFrom(service.ensureLoaded());
      expect(api.applicationPreferences).toHaveBeenCalledTimes(1);

      vi.advanceTimersByTime(60_001);
      await firstValueFrom(service.ensureLoaded());

      expect(api.applicationPreferences).toHaveBeenCalledTimes(2);
      expect(service.current()).toEqual(updated);
    } finally {
      injector.destroy();
      vi.useRealTimers();
    }
  });

  it('publie les nouveaux paramètres d’entreprise aux pages conservées en mémoire', () => {
    const api = { applicationPreferences: vi.fn() };
    const injector = Injector.create({
      providers: [
        { provide: CompanySettingsApi, useValue: api },
        {
          provide: ApplicationPreferencesService,
          useFactory: () => new ApplicationPreferencesService(),
        },
      ],
    });
    const service = injector.get(ApplicationPreferencesService);
    const company = { ...blankCompany(), legalName: 'Entreprise mise à jour', timeZone: 'Europe/Paris' };

    service.updateFromCompany(company);

    expect(service.current()).toEqual({
      timeZone: 'Europe/Paris',
      lowStockThreshold: 5,
      notificationsEnabled: true,
    });
    expect(service.companyBrand()).toMatchObject({
      legalName: 'Entreprise mise à jour',
      timeZone: 'Europe/Paris',
    });
    injector.destroy();
  });
});
