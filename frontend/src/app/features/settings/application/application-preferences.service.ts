import { Injectable, inject, signal } from '@angular/core';
import { catchError, finalize, of, shareReplay, tap, type Observable } from 'rxjs';
import { CompanySettingsApi } from '../infrastructure/company-settings.api';
import type { ApplicationPreferences, CompanyInput } from '../domain/company.contract';

const defaults: ApplicationPreferences = {
  timeZone: 'Africa/Dakar',
  lowStockThreshold: 5,
  notificationsEnabled: true,
};

@Injectable({ providedIn: 'root' })
export class ApplicationPreferencesService {
  private readonly api = inject(CompanySettingsApi);
  private request?: Observable<ApplicationPreferences>;
  private generation = 0;
  private loaded = false;
  readonly current = signal<ApplicationPreferences>(defaults);

  timeZone(): string {
    return this.current().timeZone;
  }

  load(): void {
    this.ensureLoaded().subscribe();
  }

  ensureLoaded(): Observable<ApplicationPreferences> {
    if (this.loaded) return of(this.current());
    if (this.request) return this.request;
    const generation = this.generation;
    const request = this.api.applicationPreferences().pipe(
      tap((preferences) => {
        if (generation === this.generation) {
          this.current.set(preferences);
          this.loaded = true;
        }
      }),
      catchError(() => {
        if (generation === this.generation) this.loaded = true;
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
    this.current.set({
      timeZone: input.timeZone,
      lowStockThreshold: input.lowStockThreshold,
      notificationsEnabled: input.notificationsEnabled,
    });
  }
}
