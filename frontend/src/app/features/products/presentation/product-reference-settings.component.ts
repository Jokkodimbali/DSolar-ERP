import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { finalize, forkJoin, type Observable } from 'rxjs';
import { errorMessage } from '../../../core/api/http-error';
import { ConfirmComponent } from '../../../shared/ui/confirm.component';
import { FeedbackComponent } from '../../../shared/ui/feedback.component';
import { ModalComponent } from '../../../shared/ui/modal.component';
import { UiIconComponent } from '../../../shared/ui/ui-icon.component';
import { PaginationComponent } from '../../../shared/ui/pagination.component';
import { SessionService } from '../../auth/application/session.service';
import { decimalInput, type Reference, type ReferenceKind } from '../domain/product.contract';
import { ProductsApi } from '../infrastructure/products.api';

@Component({
  selector: 'app-product-reference-settings',
  imports: [
    ReactiveFormsModule,
    ConfirmComponent,
    FeedbackComponent,
    ModalComponent,
    UiIconComponent,
    PaginationComponent,
  ],
  templateUrl: './product-reference-settings.component.html',
  styleUrl: './product-reference-settings.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProductReferenceSettingsComponent {
  private readonly api = inject(ProductsApi);
  private readonly destroy = inject(DestroyRef);
  private readonly session = inject(SessionService);
  readonly categories = signal<Reference[]>([]);
  readonly brands = signal<Reference[]>([]);
  readonly taxes = signal<Reference[]>([]);
  readonly referencePages = signal<Record<ReferenceKind, number>>({
    categories: 1,
    brands: 1,
    'tax-regimes': 1,
  });
  readonly referencePageSize = 10;
  readonly referenceKind = signal<ReferenceKind | null>(null);
  readonly referenceList = signal<ReferenceKind>('categories');
  readonly renameTarget = signal<{ kind: ReferenceKind; reference: Reference } | null>(null);
  readonly deleteTarget = signal<{ kind: 'categories' | 'brands'; reference: Reference } | null>(null);
  readonly referenceGroups = [
    { kind: 'categories', label: 'Catégories' },
    { kind: 'brands', label: 'Marques' },
    { kind: 'tax-regimes', label: 'Régimes fiscaux' },
  ] as const;
  readonly loading = signal(false);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly success = signal('');
  readonly renameName = new FormControl('', {
    nonNullable: true,
    validators: [Validators.required, Validators.maxLength(200)],
  });
  readonly referenceForm = new FormGroup({
    name: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(200)],
    }),
    code: new FormControl('', { nonNullable: true }),
    parentId: new FormControl('', { nonNullable: true }),
    rate: new FormControl('', { nonNullable: true }),
    legalBasis: new FormControl('', { nonNullable: true }),
  });

  /** Les codes des quatre familles sont techniques : ils n’apprennent rien à l’utilisateur. */
  referenceCode(code: string | null | undefined): string {
    return !code ? '—' : code.startsWith('DSOLAR-FAMILY-') ? 'Code système' : code;
  }

  constructor() {
    this.load();
  }

  load(): void {
    if (this.loading() || this.busy() || !this.session.can('products.manage')) return;
    this.loading.set(true);
    this.error.set('');
    forkJoin({
      categories: this.api.references('categories'),
      brands: this.api.references('brands'),
      taxes: this.api.references('tax-regimes'),
    })
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => this.loading.set(false)),
      )
      .subscribe({
        next: (value) => {
          this.categories.set(value.categories);
          this.brands.set(value.brands);
          this.taxes.set(value.taxes);
          this.clampReferencePages();
        },
        error: (error: unknown) => this.error.set(errorMessage(error)),
      });
  }

  referencesFor(kind: ReferenceKind): Reference[] {
    return kind === 'categories' ? this.categories() : kind === 'brands' ? this.brands() : this.taxes();
  }

  referencePageFor(kind: ReferenceKind): number {
    return this.referencePages()[kind];
  }

  referencePageCount(kind: ReferenceKind): number {
    return Math.max(1, Math.ceil(this.referencesFor(kind).length / this.referencePageSize));
  }

  pagedReferencesFor(kind: ReferenceKind): Reference[] {
    const start = (this.referencePageFor(kind) - 1) * this.referencePageSize;
    return this.referencesFor(kind).slice(start, start + this.referencePageSize);
  }

  setReferencePage(kind: ReferenceKind, page: number): void {
    this.referencePages.update((pages) => ({ ...pages, [kind]: page }));
  }

  private clampReferencePages(): void {
    this.referencePages.update((pages) => ({
      categories: Math.min(
        pages.categories,
        Math.max(1, Math.ceil(this.categories().length / this.referencePageSize)),
      ),
      brands: Math.min(pages.brands, Math.max(1, Math.ceil(this.brands().length / this.referencePageSize))),
      'tax-regimes': Math.min(
        pages['tax-regimes'],
        Math.max(1, Math.ceil(this.taxes().length / this.referencePageSize)),
      ),
    }));
  }

  openReference(kind: ReferenceKind): void {
    if (this.busy() || !this.session.can('products.manage')) return;
    this.close();
    this.referenceForm.reset();
    this.referenceKind.set(kind);
  }

  saveReference(): void {
    const kind = this.referenceKind();
    const value = this.referenceForm.getRawValue();
    if (!kind || this.busy() || !this.session.can('products.manage')) return;
    if (
      this.referenceForm.invalid ||
      !value.name.trim() ||
      (kind === 'tax-regimes' && !['0', '18'].includes(value.rate)) ||
      (kind !== 'brands' && !/^[A-Za-z0-9][A-Za-z0-9_-]{1,59}$/.test(value.code.trim()))
    ) {
      this.error.set('Renseignez un nom, un code valide et, pour la TVA, le taux 0 % ou 18 %.');
      return;
    }
    try {
      const input = {
        name: value.name.trim(),
        ...(kind !== 'brands' ? { code: value.code.trim() } : {}),
        ...(kind === 'categories' && value.parentId ? { parentId: value.parentId } : {}),
        ...(kind === 'tax-regimes'
          ? { rate: decimalInput(value.rate, 4), legalBasis: value.legalBasis.trim() }
          : {}),
      };
      this.mutate(this.api.createReference(kind, input), 'Référence créée.');
    } catch (error: unknown) {
      this.error.set(error instanceof Error ? error.message : 'Référence invalide.');
    }
  }

  rename(kind: ReferenceKind, reference: Reference): void {
    if (this.busy() || !this.session.can('products.manage')) return;
    this.close();
    this.renameName.reset(reference.name);
    this.renameTarget.set({ kind, reference });
  }

  saveRename(): void {
    const target = this.renameTarget();
    const name = this.renameName.value.trim();
    if (!target || this.busy() || !this.session.can('products.manage')) return;
    if (!name || this.renameName.invalid) {
      this.error.set('Renseignez un libellé valide.');
      return;
    }
    this.mutate(this.api.renameReference(target.kind, target.reference.id, name), 'Référence mise à jour.');
  }

  askDelete(kind: ReferenceKind, reference: Reference): void {
    if (kind === 'tax-regimes' || this.busy() || !this.session.can('products.manage')) return;
    this.close();
    this.deleteTarget.set({ kind, reference });
  }

  deleteReference(): void {
    const target = this.deleteTarget();
    if (!target || this.busy() || !this.session.can('products.manage')) return;
    this.mutate(this.api.deleteReference(target.kind, target.reference.id), 'Référence supprimée.');
  }

  close(): void {
    if (this.busy()) return;
    this.referenceKind.set(null);
    this.renameTarget.set(null);
    this.deleteTarget.set(null);
  }

  private mutate(request: Observable<unknown>, message: string): void {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    this.success.set('');
    request
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => this.busy.set(false)),
      )
      .subscribe({
        next: () => {
          // close() et load() sont ignorés tant que l’écran est occupé.
          this.busy.set(false);
          this.close();
          this.success.set(message);
          this.load();
        },
        error: (error: unknown) => this.error.set(errorMessage(error)),
      });
  }
}
