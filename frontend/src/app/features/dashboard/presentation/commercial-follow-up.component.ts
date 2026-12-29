import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { finalize } from 'rxjs';
import { errorMessage } from '../../../core/api/http-error';
import { ApplicationDatePipe } from '../../../shared/ui/application-date.pipe';
import { FeedbackComponent } from '../../../shared/ui/feedback.component';
import { PluralPipe } from '../../../shared/ui/plural.pipe';
import { StatusBadgeComponent } from '../../../shared/ui/status-badge.component';
import { UiIconComponent } from '../../../shared/ui/ui-icon.component';
import type {
  CommercialReceivable,
  CommercialReminder,
  CommercialSnapshot,
} from '../domain/commercial-dashboard.contract';
import { formatMoney } from '../domain/dashboard.contract';
import { CommercialDashboardApi } from '../infrastructure/commercial-dashboard.api';
import { CommercialDueDialogComponent } from './commercial-due-dialog.component';
import { CommercialReminderDialogComponent } from './commercial-reminder-dialog.component';

/** Créances, échéances et relances du portefeuille affiché. */
@Component({
  selector: 'app-commercial-follow-up',
  imports: [
    ApplicationDatePipe,
    CommercialDueDialogComponent,
    CommercialReminderDialogComponent,
    FeedbackComponent,
    PluralPipe,
    RouterLink,
    StatusBadgeComponent,
    UiIconComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="panel">
      <div class="dashboard-report-heading">
        <h2 class="ui-section-title"><app-ui-icon name="wallet" /> Créances et échéances</h2>
        <span class="muted small">
          {{ data().receivablesTotal }} {{ data().receivablesTotal | plural: 'commande' }} à encaisser
        </span>
      </div>
      @if (data().receivables.length) {
        <div class="ui-table" role="region" aria-label="Créances en cours" tabindex="0">
          <table>
            <thead>
              <tr>
                <th scope="col">Client</th>
                @if (wholeTeam()) {
                  <th scope="col">Commercial</th>
                }
                <th scope="col">Commande</th>
                <th scope="col">Échéance</th>
                <th scope="col">Reste à payer</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              @for (debt of data().receivables; track debt.orderId) {
                <tr>
                  <td>
                    {{ debt.customer }}
                    @if (debt.phone) {
                      <small class="commercial-secondary"
                        ><a [href]="'tel:' + debt.phone">{{ debt.phone }}</a></small
                      >
                    }
                  </td>
                  @if (wholeTeam()) {
                    <td>{{ debt.commercial ?? 'Non attribué' }}</td>
                  }
                  <td>
                    <a [routerLink]="['/ventes/commandes', debt.orderId]">{{ debt.number }}</a>
                  </td>
                  <td>
                    @if (debt.overdue) {
                      <app-status-badge
                        status="CANCELLED"
                        [label]="'En retard · ' + (debt.dueAt! | appDate: 'dd/MM/yyyy')"
                      />
                    } @else if (debt.dueAt) {
                      {{ debt.dueAt | appDate: 'dd/MM/yyyy' }}
                    } @else {
                      <span class="muted">Non fixée</span>
                    }
                  </td>
                  <td>{{ money(debt.outstanding) }}</td>
                  <td>
                    <div class="ui-actions">
                      <a
                        class="secondary table-action table-action--success table-action--icon"
                        [routerLink]="['/ventes/reglements/commande', debt.orderId]"
                        [attr.aria-label]="'Encaisser la commande ' + debt.number"
                        title="Encaisser"
                      >
                        <app-ui-icon name="wallet" /> Encaisser
                      </a>
                      <button
                        type="button"
                        class="secondary table-action table-action--edit table-action--icon"
                        [attr.aria-label]="'Fixer l’échéance de la commande ' + debt.number"
                        title="Fixer l’échéance"
                        (click)="dueDialog.set(debt)"
                      >
                        <app-ui-icon name="calendar" /> Échéance
                      </button>
                      <button
                        type="button"
                        class="secondary table-action table-action--view table-action--icon"
                        [attr.aria-label]="'Programmer une relance pour ' + debt.customer"
                        title="Programmer une relance"
                        (click)="remind(debt)"
                      >
                        <app-ui-icon name="bell" /> Relancer
                      </button>
                    </div>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
        @if (data().receivablesTotal > data().receivables.length) {
          <p class="muted small">
            Les {{ data().receivables.length }} échéances les plus proches sont affichées.
          </p>
        }
      } @else {
        <p class="muted">Aucune créance en cours.</p>
      }
    </section>
    <section class="panel">
      <div class="dashboard-report-heading">
        <h2 class="ui-section-title"><app-ui-icon name="bell" /> Relances clients</h2>
        <button type="button" class="secondary" (click)="remind(null)">
          <app-ui-icon name="plus" /> Nouvelle relance
        </button>
      </div>
      <app-feedback [message]="error()" kind="error" />
      @if (data().reminders.length) {
        <ul class="commercial-reminders">
          @for (item of data().reminders; track item.id) {
            <li>
              <div>
                <div class="commercial-reminder-title">
                  <strong>{{ item.customer }}</strong>
                  @if (late(item)) {
                    <app-status-badge status="PENDING" label="À faire" />
                  }
                </div>
                <p>{{ item.note }}</p>
                <small class="muted">
                  @if (wholeTeam() && item.commercial) {
                    {{ item.commercial }} ·
                  }
                  {{ item.dueAt | appDate: 'dd/MM/yyyy' }}
                  @if (item.orderId) {
                    · <a [routerLink]="['/ventes/commandes', item.orderId]">{{ item.order }}</a>
                  }
                  @if (item.phone) {
                    · <a [href]="'tel:' + item.phone">{{ item.phone }}</a>
                  }
                </small>
              </div>
              <button
                type="button"
                class="secondary"
                [disabled]="busy()"
                [attr.aria-label]="'Relance terminée : ' + item.customer"
                (click)="complete(item)"
              >
                <app-ui-icon name="check" /> Terminée
              </button>
            </li>
          }
        </ul>
      } @else {
        <p class="muted">Aucune relance en attente.</p>
      }
    </section>
    @if (dueDialog(); as debt) {
      <app-commercial-due-dialog
        [debt]="debt"
        (saved)="done('Échéance enregistrée.')"
        (cancelled)="dueDialog.set(null)"
      />
    }
    @if (reminderDialog(); as target) {
      <app-commercial-reminder-dialog
        [debt]="target.debt"
        (saved)="done('Relance programmée.')"
        (cancelled)="reminderDialog.set(null)"
      />
    }
  `,
})
export class CommercialFollowUpComponent {
  private readonly api = inject(CommercialDashboardApi);
  private readonly destroy = inject(DestroyRef);
  readonly data = input.required<CommercialSnapshot>();
  /** Vue de l’équipe : chaque ligne indique son responsable. */
  readonly wholeTeam = computed(() => this.data().commercialId === null);
  readonly changed = output<string>();
  readonly dueDialog = signal<CommercialReceivable | null>(null);
  readonly reminderDialog = signal<{ debt: CommercialReceivable | null } | null>(null);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly money = formatMoney;

  late(item: CommercialReminder): boolean {
    return Date.parse(item.dueAt) <= Date.now();
  }

  remind(debt: CommercialReceivable | null): void {
    this.reminderDialog.set({ debt });
  }

  done(message: string): void {
    this.dueDialog.set(null);
    this.reminderDialog.set(null);
    this.changed.emit(message);
  }

  complete(item: CommercialReminder): void {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    this.api
      .completeReminder(item.id)
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => this.busy.set(false)),
      )
      .subscribe({
        next: () => this.done('Relance terminée.'),
        error: (error: unknown) => this.error.set(errorMessage(error)),
      });
  }
}
