import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  inject,
  signal,
  viewChild,
  type ElementRef,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { finalize } from 'rxjs';
import { RouterLink } from '@angular/router';
import { DismissOutsideDirective } from '../../../shared/ui/dismiss-outside.directive';
import { FeedbackComponent } from '../../../shared/ui/feedback.component';
import { EmptyStateComponent } from '../../../shared/ui/empty-state.component';
import { UiIconComponent } from '../../../shared/ui/ui-icon.component';
import { SessionService } from '../../auth/application/session.service';
import { searchLink, type SearchGroup } from '../domain/search.contract';
import { SearchApi } from '../infrastructure/search.api';

import { AutoFilterSubmitDirective } from '../../../shared/ui/auto-filter-submit.directive';
@Component({
  selector: 'app-global-search',
  imports: [
    AutoFilterSubmitDirective,
    DismissOutsideDirective,
    ReactiveFormsModule,
    FeedbackComponent,
    EmptyStateComponent,
    UiIconComponent,
    RouterLink,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './global-search.component.html',
  styleUrl: './global-search.component.css',
  host: { '(document:keydown)': 'shortcut($event)' },
})
export class GlobalSearchComponent {
  private readonly api = inject(SearchApi);
  private readonly destroy = inject(DestroyRef);
  private readonly session = inject(SessionService);
  readonly query = new FormControl('', { nonNullable: true, validators: [Validators.maxLength(120)] });
  readonly open = signal(false);
  readonly busy = signal(false);
  readonly submitted = signal('');
  readonly searchingFor = signal('');
  readonly groups = signal<SearchGroup[]>([]);

  private readonly searchField = viewChild<ElementRef<HTMLInputElement>>('searchField');

  shortcut(event: KeyboardEvent): void {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      this.searchField()?.nativeElement.focus();
    }
  }

  link(label: string, id: string) {
    return searchLink(label, id, (...permissions) => this.session.can(...permissions));
  }

  dismiss(reason: 'outside' | 'escape'): void {
    this.open.set(false);
    if (reason === 'escape') this.searchField()?.nativeElement.focus();
  }

  search(): void {
    const query = this.query.value.trim();
    if (this.busy() || !this.session.authenticated() || this.query.invalid || query.length < 1) return;
    const epoch = this.session.sessionVersion();
    this.searchingFor.set(query);
    this.open.set(true);
    this.busy.set(true);
    this.api
      .search(query)
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => {
          this.busy.set(false);
        }),
      )
      .subscribe((groups) => {
        if (epoch === this.session.sessionVersion() && this.session.authenticated()) {
          this.submitted.set(query);
          this.groups.set(groups);
        }
      });
  }
}
