import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { finalize, type Observable } from 'rxjs';
import { errorMessage } from '../../../core/api/http-error';
import { FeedbackComponent } from '../../../shared/ui/feedback.component';
import { ModalComponent } from '../../../shared/ui/modal.component';
import { UiIconComponent } from '../../../shared/ui/ui-icon.component';
import { SessionService } from '../../auth/application/session.service';
import type { parseCategories } from '../domain/expense.contract';
import { ExpensesApi } from '../infrastructure/expenses.api';
import { PluralPipe } from '../../../shared/ui/plural.pipe';

type ExpenseCategory = ReturnType<typeof parseCategories>[number];

@Component({
  selector: 'app-expense-category-settings',
  imports: [PluralPipe, ReactiveFormsModule, FeedbackComponent, ModalComponent, UiIconComponent],
  templateUrl: './expense-category-settings.component.html',
  styleUrl: './expense-category-settings.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ExpenseCategorySettingsComponent {
  private readonly api = inject(ExpensesApi);
  private readonly destroy = inject(DestroyRef);
  private readonly session = inject(SessionService);
  readonly categories = signal<ExpenseCategory[]>([]);
  readonly editing = signal<ExpenseCategory | 'new' | null>(null);
  readonly loading = signal(false);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly success = signal('');
  readonly name = new FormControl('', {
    nonNullable: true,
    validators: [Validators.required, Validators.maxLength(100)],
  });

  constructor() {
    this.load();
  }

  load(): void {
    if (this.loading() || this.busy() || !this.session.can('sales.manage')) return;
    this.loading.set(true);
    this.error.set('');
    this.api
      .categories()
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => this.loading.set(false)),
      )
      .subscribe({
        next: (items) => this.categories.set(items),
        error: (error: unknown) => this.error.set(errorMessage(error)),
      });
  }

  create(): void {
    if (this.busy() || !this.session.can('sales.manage')) return;
    this.error.set('');
    this.name.reset('');
    this.editing.set('new');
  }

  edit(category: ExpenseCategory): void {
    if (this.busy() || !this.session.can('sales.manage')) return;
    this.error.set('');
    this.name.reset(category.name);
    this.editing.set(category);
  }

  save(): void {
    if (this.busy() || !this.session.can('sales.manage')) return;
    this.name.markAsTouched();
    const value = this.name.value.trim();
    if (this.name.invalid || !value) {
      this.error.set('Saisissez un nom de catégorie valide.');
      return;
    }
    const target = this.editing();
    const request =
      target && target !== 'new' ? this.api.renameCategory(target.id, value) : this.api.createCategory(value);
    this.mutate(request, target && target !== 'new' ? 'Catégorie modifiée.' : 'Catégorie créée.');
  }

  close(): void {
    if (!this.busy()) this.editing.set(null);
  }

  private mutate(request: Observable<ExpenseCategory>, message: string): void {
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
