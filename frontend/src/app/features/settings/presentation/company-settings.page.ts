import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, NavigationEnd, Router } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { catchError, filter, finalize, of, pairwise } from 'rxjs';
import { errorMessage } from '../../../core/api/http-error';
import { ConfirmComponent } from '../../../shared/ui/confirm.component';
import { FeedbackComponent } from '../../../shared/ui/feedback.component';
import { UiIconComponent } from '../../../shared/ui/ui-icon.component';
import type { Permission } from '../../auth/domain/auth.contract';
import { SessionService } from '../../auth/application/session.service';
import { UsersPage } from '../../users/presentation/users.page';
import { StoresPage } from '../../stores/presentation/stores.page';
import { ProductReferenceSettingsComponent } from '../../products/presentation/product-reference-settings.component';
import { ExpenseCategorySettingsComponent } from '../../expenses/presentation/expense-category-settings.component';
import { CashRegisterSettingsComponent } from '../../treasury/presentation/cash-register-settings.component';
import { ApplicationPreferencesService } from '../application/application-preferences.service';
import {
  blankCompany,
  companyFields,
  companyInput,
  phoneDigits,
  validAdditionalPhone,
  type CompanyField,
  type CompanySettings,
} from '../domain/company.contract';
import { CompanySettingsApi } from '../infrastructure/company-settings.api';
import { PageHeaderComponent } from '../../../shared/ui/page-header.component';

type CompanyAssetKey = 'logo' | 'stamp' | 'signature';
type CompanyAssetField = 'logoUrl' | 'stampUrl' | 'signatureUrl';

type SettingsSection = 'company' | 'catalogue' | 'users' | 'stores' | 'expenses' | 'cash-registers';

@Component({
  selector: 'app-company-settings',
  imports: [
    PageHeaderComponent,
    ConfirmComponent,
    FeedbackComponent,
    ProductReferenceSettingsComponent,
    UsersPage,
    StoresPage,
    ExpenseCategorySettingsComponent,
    CashRegisterSettingsComponent,
    UiIconComponent,
  ],
  templateUrl: './company-settings.page.html',
  styleUrl: './company-settings.page.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CompanySettingsPage {
  private readonly api = inject(CompanySettingsApi);
  private readonly destroy = inject(DestroyRef);
  private readonly session = inject(SessionService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly preferences = inject(ApplicationPreferencesService);
  readonly saved = signal<CompanySettings | null>(null);
  readonly draft = signal(blankCompany());
  readonly logoPreview = signal('');
  readonly stampPreview = signal('');
  readonly signaturePreview = signal('');
  readonly assetPreviews = {
    logo: this.logoPreview,
    stamp: this.stampPreview,
    signature: this.signaturePreview,
  };
  readonly companyAssets = [
    {
      key: 'logo',
      field: 'logoUrl',
      title: 'Logo de l’entreprise',
      description: 'Il apparaît sur les documents générés par l’application.',
    },
    {
      key: 'stamp',
      field: 'stampUrl',
      title: 'Cachet de l’entreprise',
      description: 'Le cachet est placé au bas des devis et des factures.',
    },
    {
      key: 'signature',
      field: 'signatureUrl',
      title: 'Signature de l’entreprise',
      description: 'La signature est placée au bas des devis et des factures.',
    },
  ] as const;
  readonly pending = signal<CompanySettings | null>(null);
  readonly busy = signal(false);
  readonly reloadRequired = signal(false);
  readonly error = signal('');
  readonly success = signal('');
  readonly dirty = computed(() => JSON.stringify(this.saved()?.input) !== JSON.stringify(this.draft()));
  readonly activeSection = signal<SettingsSection>('company');
  readonly visitedSections = signal<ReadonlySet<SettingsSection>>(new Set<SettingsSection>(['company']));
  readonly sections = [
    { id: 'company', label: 'Entreprise', permission: 'users.manage' },
    { id: 'catalogue', label: 'Catalogue', permission: 'products.manage' },
    { id: 'users', label: 'Utilisateurs et accès', permission: 'users.manage' },
    { id: 'stores', label: 'Magasins', permission: 'stores.manage' },
    { id: 'expenses', label: 'Dépenses', permission: 'sales.manage' },
    { id: 'cash-registers', label: 'Caisses', permission: 'sales.manage' },
  ] as const;
  readonly groups = [
    {
      id: 'identity',
      label: 'Identité de l’entreprise',
      description: 'Raison sociale, logo et identifiants officiels.',
      fields: companyFields.filter((field) => field.group === 'identity'),
    },
    {
      id: 'contact',
      label: 'Coordonnées',
      description: 'Informations utilisées pour joindre votre entreprise.',
      fields: companyFields.filter((field) => field.group === 'contact'),
    },
    {
      id: 'documents',
      label: 'Documents commerciaux',
      description: 'Mentions et coordonnées qui apparaissent sur vos documents.',
      fields: companyFields.filter((field) => field.group === 'documents'),
    },
    {
      id: 'preferences',
      label: 'Préférences',
      description: 'Paramètres régionaux et seuils de stock.',
      fields: companyFields.filter((field) => field.group === 'preferences'),
    },
  ];
  private readonly assetPaths = new Map<CompanyAssetKey, string>();
  private readonly assetObjectUrls = new Map<CompanyAssetKey, string>();

  constructor() {
    this.destroy.onDestroy(() => {
      this.assetObjectUrls.forEach((url) => URL.revokeObjectURL(url));
    });
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroy)).subscribe((params) => {
      const section = params.get('section');
      const requested = this.isSettingsSection(section) ? section : null;
      const selected =
        requested && this.canViewSection(this.sections.find((item) => item.id === requested)!.permission)
          ? requested
          : this.sections.find((item) => this.canViewSection(item.permission))?.id;
      if (selected) this.selectSection(selected, false);
    });
    this.router.events
      .pipe(
        filter((event): event is NavigationEnd => event instanceof NavigationEnd),
        pairwise(),
        filter(
          ([previous, current]) =>
            (previous.urlAfterRedirects.split('?')[0] ?? '') !== '/parametres' &&
            (current.urlAfterRedirects.split('?')[0] ?? '') === '/parametres',
        ),
        takeUntilDestroyed(this.destroy),
      )
      .subscribe(() => {
        if (this.saved() && !this.dirty() && !this.busy() && !this.pending()) this.load();
      });
  }

  canViewSection(permission: Permission | null): boolean {
    return permission === null || this.session.can(permission);
  }

  selectSection(section: SettingsSection, updateUrl = true): void {
    const configuration = this.sections.find((item) => item.id === section);
    if (!configuration || !this.canViewSection(configuration.permission)) return;
    this.activeSection.set(section);
    this.visitedSections.update((visited) =>
      visited.has(section) ? visited : new Set([...visited, section]),
    );
    if (updateUrl) {
      void this.router.navigate([], {
        relativeTo: this.route,
        queryParams: { section },
        queryParamsHandling: 'merge',
        replaceUrl: true,
      });
    }
    if (section === 'company' && !this.saved() && !this.busy()) this.load();
  }

  private isSettingsSection(value: string | null): value is SettingsSection {
    return this.sections.some((section) => section.id === value);
  }

  load(): void {
    if (this.busy() || this.pending() || !this.session.can('users.manage')) return;
    this.busy.set(true);
    this.error.set('');
    this.reloadRequired.set(false);
    this.saved.set(null);
    this.draft.set(blankCompany());
    this.api
      .current()
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => this.busy.set(false)),
      )
      .subscribe({
        next: (value) => {
          this.saved.set(value);
          this.draft.set(value.input);
          this.preferences.updateFromCompany(value.input);
          this.loadAssetPreview('logo', value.input.logoUrl);
          this.loadAssetPreview('stamp', value.input.stampUrl);
          this.loadAssetPreview('signature', value.input.signatureUrl);
        },
        error: (error: unknown) => this.error.set(errorMessage(error)),
      });
  }

  updateField(key: CompanyField, value: string): void {
    this.draft.update((draft) => ({ ...draft, [key]: value }));
  }

  addAdditionalPhone(): void {
    this.draft.update((draft) => ({
      ...draft,
      additionalPhones: [...(draft.additionalPhones ?? []), ''].slice(0, 5),
    }));
  }

  updateAdditionalPhone(index: number, value: string): void {
    this.draft.update((draft) => ({
      ...draft,
      additionalPhones: (draft.additionalPhones ?? []).map((phone, position) =>
        position === index ? value : phone,
      ),
    }));
  }

  additionalPhoneError(index: number): string {
    const phones = this.draft().additionalPhones ?? [];
    const phone = phones[index] ?? '';
    if (!phone.trim()) return 'Saisissez ce numéro ou supprimez cette ligne.';
    if (!validAdditionalPhone(phone)) return 'Saisissez un numéro valide avec au moins sept chiffres.';
    const digits = phoneDigits(phone);
    if (
      [this.draft().phone, ...phones.filter((_, position) => position !== index)]
        .filter(Boolean)
        .some((other) => phoneDigits(other) === digits)
    )
      return 'Ce numéro est déjà renseigné.';
    return '';
  }

  removeAdditionalPhone(index: number): void {
    this.draft.update((draft) => ({
      ...draft,
      additionalPhones: (draft.additionalPhones ?? []).filter((_, position) => position !== index),
    }));
  }

  thresholdChange(value: number): void {
    this.draft.update((draft) => ({ ...draft, lowStockThreshold: value }));
  }

  taxRateChange(value: string): void {
    this.draft.update((draft) => ({ ...draft, defaultTaxRate: value.replace(',', '.') }));
  }

  notificationsChange(value: boolean): void {
    this.draft.update((draft) => ({ ...draft, notificationsEnabled: value }));
  }

  removeAsset(asset: CompanyAssetKey): void {
    const field = this.assetField(asset);
    this.draft.update((draft) => ({ ...draft, [field]: '' }));
    this.loadAssetPreview(asset, '');
  }

  upload(input: HTMLInputElement, asset: CompanyAssetKey): void {
    const file = input.files?.[0];
    input.value = '';
    if (!file || !this.ready()) return;
    if (!['image/png', 'image/jpeg'].includes(file.type) || file.size > 2 * 1024 * 1024 || !file.size) {
      this.error.set('Sélectionnez une image PNG ou JPEG de 2 Mo maximum.');
      return;
    }
    this.busy.set(true);
    this.error.set('');
    this.success.set('');
    this.api
      .upload(file, asset)
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => this.busy.set(false)),
      )
      .subscribe({
        next: (url) => {
          const field = this.assetField(asset);
          this.draft.update((draft) => ({ ...draft, [field]: url }));
          this.loadAssetPreview(asset, url);
          const title = this.companyAssets.find((item) => item.key === asset)?.title ?? 'Image';
          this.success.set(`${title} téléversé. Enregistrez les paramètres pour l’utiliser.`);
        },
        error: (error: unknown) => this.error.set(errorMessage(error)),
      });
  }

  private assetField(asset: CompanyAssetKey): CompanyAssetField {
    return asset === 'logo' ? 'logoUrl' : asset === 'stamp' ? 'stampUrl' : 'signatureUrl';
  }

  private loadAssetPreview(asset: CompanyAssetKey, path: string): void {
    this.assetPaths.set(asset, path);
    const preview = this.assetPreviews[asset];
    const previousUrl = this.assetObjectUrls.get(asset);
    if (previousUrl) URL.revokeObjectURL(previousUrl);
    this.assetObjectUrls.delete(asset);
    if (!path) {
      preview.set('');
      return;
    }
    this.api
      .image(path)
      .pipe(
        takeUntilDestroyed(this.destroy),
        catchError(() => of(null)),
      )
      .subscribe((blob) => {
        if (this.assetPaths.get(asset) !== path) return;
        if (!blob || !['image/png', 'image/jpeg'].includes(blob.type)) return;
        const nextUrl = URL.createObjectURL(blob);
        const currentUrl = this.assetObjectUrls.get(asset);
        if (currentUrl) URL.revokeObjectURL(currentUrl);
        this.assetObjectUrls.set(asset, nextUrl);
        preview.set(nextUrl);
      });
  }

  private ready(): boolean {
    return !!this.saved() && !this.busy() && !this.pending() && this.session.can('users.manage');
  }

  prepare(): void {
    const saved = this.saved();
    if (!saved || !this.ready() || !this.dirty() || this.reloadRequired()) return;
    this.error.set('');
    this.success.set('');
    try {
      this.pending.set({ revision: saved.revision, input: companyInput(this.draft()) });
    } catch (error: unknown) {
      this.error.set(error instanceof Error ? error.message : 'Paramètres invalides.');
    }
  }

  save(): void {
    const pending = this.pending();
    if (!pending || this.busy() || !this.session.can('users.manage')) return;
    this.busy.set(true);
    this.api
      .save(pending)
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => this.busy.set(false)),
      )
      .subscribe({
        next: (saved) => {
          this.saved.set(saved);
          this.draft.set(saved.input);
          this.pending.set(null);
          this.preferences.updateFromCompany(saved.input);
          this.success.set('Configuration de l’application enregistrée.');
        },
        error: (error: unknown) => {
          this.pending.set(null);
          this.reloadRequired.set(true);
          this.error.set(
            errorMessage(error) + ' Rechargez la dernière version avant une nouvelle tentative.',
          );
        },
      });
  }

  reset(): void {
    const saved = this.saved();
    if (saved && this.ready()) {
      this.draft.set(saved.input);
      this.loadAssetPreview('logo', saved.input.logoUrl);
      this.loadAssetPreview('stamp', saved.input.stampUrl);
      this.loadAssetPreview('signature', saved.input.signatureUrl);
    }
  }
}
