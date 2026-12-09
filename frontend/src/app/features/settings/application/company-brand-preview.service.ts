import { DestroyRef, Injectable, effect, inject, signal, type WritableSignal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import { catchError, filter, finalize, of } from 'rxjs';
import { CompanySettingsApi } from '../infrastructure/company-settings.api';
import { ApplicationPreferencesService } from './application-preferences.service';

type BrandAsset = 'logo' | 'stamp' | 'signature';

/**
 * Identité de l'entreprise pour l'aperçu des documents de vente : coordonnées, logo, cachet et signature.
 * Les images protégées sont téléchargées puis exposées en URL `blob:` révoquées à la destruction.
 *
 * À fournir au niveau du composant (`providers: [CompanyBrandPreview]`) pour suivre son cycle de vie.
 */
@Injectable()
export class CompanyBrandPreview {
  private readonly companyApi = inject(CompanySettingsApi);
  private readonly preferences = inject(ApplicationPreferencesService);
  private readonly router = inject(Router);
  private readonly destroy = inject(DestroyRef);

  readonly company = this.preferences.companyBrand;
  readonly logo = signal('');
  readonly stamp = signal('');
  readonly signature = signal('');
  readonly loading = signal(false);
  readonly error = signal(false);

  private readonly previews: Record<BrandAsset, WritableSignal<string>> = {
    logo: this.logo,
    stamp: this.stamp,
    signature: this.signature,
  };
  private readonly objectUrls: Record<BrandAsset, string> = { logo: '', stamp: '', signature: '' };
  private readonly paths: Record<BrandAsset, string> = { logo: '', stamp: '', signature: '' };
  private loaded = false;
  private requesting = false;

  constructor() {
    this.destroy.onDestroy(() => {
      Object.values(this.objectUrls).forEach((url) => {
        if (url) URL.revokeObjectURL(url);
      });
    });
    effect((onCleanup) => {
      const subscriptions = [
        this.syncAsset('logo', this.company().logoUrl),
        this.syncAsset('stamp', this.company().stampUrl),
        this.syncAsset('signature', this.company().signatureUrl),
      ];
      onCleanup(() => subscriptions.forEach((subscription) => subscription?.unsubscribe()));
    });
    this.load();
    this.router.events
      .pipe(
        filter((event): event is NavigationEnd => event instanceof NavigationEnd),
        filter((event) => /^\/ventes\/nouvelle(?:\/|$)/.test(event.urlAfterRedirects.split('?')[0] ?? '')),
        takeUntilDestroyed(this.destroy),
      )
      .subscribe(() => this.load());
  }

  /** Téléphones et e-mail sur une ligne, séparés par « · ». */
  contactLine(): string {
    const company = this.company();
    return [company.phone, ...(company.additionalPhones ?? []), company.email]
      .filter((value) => Boolean(value))
      .join(' · ');
  }

  private load(): void {
    if (this.loaded || this.requesting) return;
    this.requesting = true;
    this.loading.set(true);
    this.error.set(false);
    this.companyApi
      .documentBrand()
      .pipe(
        takeUntilDestroyed(this.destroy),
        catchError(() => {
          this.error.set(true);
          return of(null);
        }),
        finalize(() => {
          this.requesting = false;
          this.loading.set(false);
        }),
      )
      .subscribe((brand) => {
        if (!brand) return;
        this.preferences.updateBrand(brand);
        this.loaded = true;
      });
  }

  private syncAsset(asset: BrandAsset, path: string) {
    if (path === this.paths[asset]) return null;
    this.paths[asset] = path;
    const oldUrl = this.objectUrls[asset];
    if (oldUrl) URL.revokeObjectURL(oldUrl);
    this.objectUrls[asset] = '';
    this.previews[asset].set('');
    if (!path) return null;
    return this.companyApi
      .image(path)
      .pipe(catchError(() => of(null)))
      .subscribe((blob) => {
        if (this.paths[asset] !== path) return;
        if (!blob || !['image/png', 'image/jpeg'].includes(blob.type)) return;
        const url = URL.createObjectURL(blob);
        this.objectUrls[asset] = url;
        this.previews[asset].set(url);
      });
  }
}
