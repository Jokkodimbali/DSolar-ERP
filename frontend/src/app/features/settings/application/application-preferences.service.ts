import { Injectable, inject, signal } from '@angular/core';
import { catchError, finalize, of, shareReplay, tap, type Observable } from 'rxjs';
import { CompanySettingsApi } from '../infrastructure/company-settings.api';
import {
  blankCompanyBrand,
  type ApplicationPreferences,
  type CompanyBrand,
  type CompanyInput,
} from '../domain/company.contract';

const defaults: ApplicationPreferences = {
  timeZone: 'Africa/Dakar',
  lowStockThreshold: 5,
  notificationsEnabled: true,
};

const REFRESH_AFTER_MS = 60_000;

@Injectable({ providedIn: 'root' })
export class ApplicationPreferencesService {
  private readonly api = inject(CompanySettingsApi);
  private request?: Observable<ApplicationPreferences>;
  private generation = 0;
  private loaded = false;
  private loadedAt = 0;
  readonly ready = signal(false);
  readonly current = signal<ApplicationPreferences>(defaults);
  readonly companyBrand = signal<CompanyBrand>(blankCompanyBrand());

  timeZone(): string {
    return this.current().timeZone;
  }

  load(): void {
    this.ensureLoaded().subscribe();
  }

  ensureLoaded(): Observable<ApplicationPreferences> {
    if (this.loaded && Date.now() - this.loadedAt < REFRESH_AFTER_MS) return of(this.current());
    if (this.request) return this.request;
    const generation = this.generation;
    const request = this.api.applicationPreferences().pipe(
      tap((preferences) => {
        if (generation === this.generation) {
          const current = this.current();
          if (
            current.timeZone !== preferences.timeZone ||
            current.lowStockThreshold !== preferences.lowStockThreshold ||
            current.notificationsEnabled !== preferences.notificationsEnabled
          )
            this.current.set(preferences);
          this.loaded = true;
          this.loadedAt = Date.now();
          this.ready.set(true);
        }
      }),
      catchError(() => {
        if (generation === this.generation) {
          this.loaded = true;
          this.loadedAt = Date.now();
          this.ready.set(true);
        }
        return of(this.current());
      }),
      finalize(() => {
        if (this.request === request) this.request = undefined;
      }),
      shareReplay({ bufferSize: 1, refCount: false }),
    );
    this.request = request;
    return request;
  }

  updateFromCompany(input: CompanyInput): void {
    this.generation += 1;
    this.loaded = true;
    this.loadedAt = Date.now();
    this.current.set({
      timeZone: input.timeZone,
      lowStockThreshold: input.lowStockThreshold,
      notificationsEnabled: input.notificationsEnabled,
    });
    this.companyBrand.set(input);
    this.ready.set(true);
  }

  updateBrand(brand: CompanyBrand): void {
    this.companyBrand.set(brand);
  }
}
