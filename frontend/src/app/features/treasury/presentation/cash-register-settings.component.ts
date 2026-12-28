import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { finalize, forkJoin, type Observable } from 'rxjs';
import { errorMessage } from '../../../core/api/http-error';
import { FeedbackComponent } from '../../../shared/ui/feedback.component';
import { ModalComponent } from '../../../shared/ui/modal.component';
import { UiIconComponent } from '../../../shared/ui/ui-icon.component';
import { SessionService } from '../../auth/application/session.service';
import type { Store } from '../../stores/domain/store.contract';
import { StoresApi } from '../../stores/infrastructure/stores.api';
import type { CashRegister } from '../domain/treasury.contract';
import { TreasuryApi } from '../infrastructure/treasury.api';
import { PluralPipe } from '../../../shared/ui/plural.pipe';

@Component({
  selector: 'app-cash-register-settings',
  imports: [PluralPipe, ReactiveFormsModule, RouterLink, FeedbackComponent, ModalComponent, UiIconComponent],
  templateUrl: './cash-register-settings.component.html',
  styleUrl: './cash-register-settings.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CashRegisterSettingsComponent {
  private readonly api = inject(TreasuryApi);
  private readonly storesApi = inject(StoresApi);
  private readonly destroy = inject(DestroyRef);
  private readonly session = inject(SessionService);
  readonly registers = signal<CashRegister[]>([]);
  readonly stores = signal<Store[]>([]);
  readonly activeStores = computed(() => this.stores().filter((store) => store.status === 'ACTIVE'));
  readonly editing = signal<CashRegister | 'new' | null>(null);
  readonly loading = signal(false);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly success = signal('');
  readonly form = new FormGroup({
    storeId: new FormControl('', { nonNullable: true }),
    name: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(100)],
    }),
  });

  constructor() {
    this.load();
  }

  load(): void {
    if (this.loading() || this.busy() || !this.session.can('sales.manage')) return;
    this.loading.set(true);
    this.error.set('');
    forkJoin({ registers: this.api.registers(), stores: this.storesApi.list() })
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => this.loading.set(false)),
      )
      .subscribe({
        next: ({ registers, stores }) => {
          this.registers.set(registers);
          this.stores.set(stores);
        },
        error: (error: unknown) => this.error.set(errorMessage(error)),
      });
  }

  openCreate(): void {
    if (this.busy() || !this.activeStores().length || !this.session.can('sales.manage')) return;
    this.form.reset({ storeId: '', name: '' });
    this.form.controls.storeId.enable();
    this.editing.set('new');
    this.error.set('');
  }

  edit(register: CashRegister): void {
    if (this.busy() || !this.session.can('sales.manage')) return;
    this.form.reset({ storeId: register.storeId, name: register.name });
    this.form.controls.storeId.disable();
    this.editing.set(register);
    this.error.set('');
  }

  save(): void {
    const target = this.editing();
    if (!target || this.busy() || !this.session.can('sales.manage')) return;
    this.form.markAllAsTouched();
    const value = this.form.getRawValue();
    const name = value.name.trim();
    if (
      this.form.controls.name.invalid ||
      !name ||
      (target === 'new' && !this.activeStores().some((store) => store.id === value.storeId))
    ) {
      this.error.set('Sélectionnez un magasin actif et saisissez un nom de caisse valide.');
      return;
    }
    const request = target === 'new' ? this.api.create(value.storeId, name) : this.api.rename(target, name);
    this.mutate(request, target === 'new' ? 'Caisse créée.' : 'Caisse modifiée.');
  }

  storeName(id: string): string {
    return this.stores().find((store) => store.id === id)?.name ?? 'Magasin indisponible';
  }

  close(): void {
    if (!this.busy()) this.editing.set(null);
  }

  private mutate(request: Observable<unknown>, message: string): void {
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
          this.editing.set(null);
          this.success.set(message);
          this.load();
        },
        error: (error: unknown) => this.error.set(errorMessage(error)),
      });
  }
}
