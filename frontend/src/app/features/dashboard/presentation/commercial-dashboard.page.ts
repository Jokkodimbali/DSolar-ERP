import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subject, catchError, map, of, switchMap } from 'rxjs';
import { errorMessage } from '../../../core/api/http-error';
import { FeedbackComponent } from '../../../shared/ui/feedback.component';
import { KpiCardComponent } from '../../../shared/ui/kpi-card.component';
import { PageHeaderComponent } from '../../../shared/ui/page-header.component';
import { UiIconComponent } from '../../../shared/ui/ui-icon.component';
import { SessionService } from '../../auth/application/session.service';
import {
  formatRate,
  type CommercialFigures,
  type CommercialSnapshot,
  type CommercialTeamRow,
} from '../domain/commercial-dashboard.contract';
import { formatMoney } from '../domain/dashboard.contract';
import { CommercialDashboardApi } from '../infrastructure/commercial-dashboard.api';
import { CommercialChartComponent } from './commercial-chart.component';
import { CommercialFollowUpComponent } from './commercial-follow-up.component';
import { CommercialGoalDialogComponent } from './commercial-goal-dialog.component';
import { CommercialGoalsComponent } from './commercial-goals.component';
import { CommercialTeamComponent } from './commercial-team.component';

interface GoalTarget {
  readonly commercialId: string;
  readonly name: string;
  readonly targets: CommercialFigures['targets'];
}

@Component({
  selector: 'app-commercial-dashboard-page',
  imports: [
    CommercialChartComponent,
    CommercialFollowUpComponent,
    CommercialGoalDialogComponent,
    CommercialGoalsComponent,
    CommercialTeamComponent,
    FeedbackComponent,
    KpiCardComponent,
    PageHeaderComponent,
    UiIconComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="dashboard-workspace" [attr.aria-busy]="loading()">
      <app-page-header
        eyebrow="PILOTAGE"
        [heading]="admin ? 'Performances commerciales' : 'Mon activité'"
        [description]="
          admin
            ? 'Résultats, objectifs et créances de votre équipe.'
            : 'Vos ventes, vos encaissements et les clients à relancer.'
        "
      >
        @if (admin) {
          <label class="ui-field dashboard-period">
            <span>Commercial</span>
            <select #owner (change)="select(owner.value)">
              <option value="" [selected]="!commercialId()">Toute l’équipe</option>
              @for (item of commercials(); track item.commercialId) {
                <option [value]="item.commercialId" [selected]="item.commercialId === commercialId()">
                  {{ item.name }}
                </option>
              }
            </select>
          </label>
        }
        <label class="ui-field dashboard-period">
          <span>Période des indicateurs</span>
          <span class="dashboard-period-control">
            <app-ui-icon name="calendar" />
            <input
              #monthInput
              type="month"
              min="2000-01"
              [max]="currentMonth"
              [value]="month()"
              (change)="changeMonth(monthInput.value)"
            />
          </span>
        </label>
        <button type="button" class="secondary" [disabled]="loading()" (click)="load()">
          <app-ui-icon name="refresh" /> Actualiser
        </button>
      </app-page-header>
      <div class="dashboard-feedback" aria-live="polite">
        <app-feedback [message]="loading() ? 'Mise à jour des indicateurs…' : ''" />
        <app-feedback [message]="error()" kind="error" />
        <app-feedback [message]="success()" kind="success" />
      </div>
      @if (data(); as report) {
        <section class="dashboard-performance" aria-labelledby="commercial-figures">
          <div class="dashboard-section-heading">
            <div>
              <span class="dashboard-section-kicker">Repères clés</span>
              <h2 id="commercial-figures">{{ selectedName() ?? 'Chiffres de la période' }}</h2>
            </div>
            <span class="dashboard-period-label"><app-ui-icon name="calendar" /> {{ monthLabel() }}</span>
          </div>
          <div class="kpi-grid dashboard-kpi-grid commercial-kpis">
            <app-kpi-card
              icon="trend"
              tone="green"
              label="Chiffre d’affaires net"
              [value]="money(report.revenue)"
              description="Factures émises, avoirs déduits"
            />
            <app-kpi-card
              icon="cart"
              tone="green"
              label="Ventes confirmées"
              [value]="report.sales"
              [description]="'Pour ' + money(report.salesAmount)"
            />
            <app-kpi-card
              icon="cart"
              tone="green"
              label="Commandes du site prises en charge"
              [value]="report.siteOrdersManaged"
              description="Première validation pendant le mois sélectionné"
            />
            <app-kpi-card
              icon="wallet"
              tone="green"
              label="Encaissements"
              [value]="money(report.collected)"
              description="Net des annulations"
            />
            <app-kpi-card
              icon="alert"
              tone="green"
              label="Impayés"
              [value]="money(report.outstanding)"
              [description]="
                report.overdue === '0.00'
                  ? 'Aucun retard · hors période'
                  : money(report.overdue) + ' en retard'
              "
            />
            <app-kpi-card
              icon="receipt"
              tone="green"
              label="Devis proforma"
              [value]="report.proformas"
              description="Créés pendant le mois"
            />
            <app-kpi-card
              icon="check"
              tone="green"
              label="Taux de conversion"
              [value]="report.proformas ? rate(report.conversionRate) : '—'"
              [description]="report.converted + ' sur ' + report.proformas + ' devis validés'"
            />
          </div>
        </section>
        <div class="dashboard-primary commercial-primary">
          <app-commercial-chart [months]="report.monthly" />
          <app-commercial-goals [report]="report">
            @if (goalTarget(); as target) {
              <button
                type="button"
                class="secondary"
                aria-label="Fixer les objectifs"
                (click)="goalDialog.set(target)"
              >
                <app-ui-icon name="edit" /> Fixer
              </button>
            }
          </app-commercial-goals>
        </div>
        @if (admin && !report.commercialId) {
          <app-commercial-team [rows]="report.team" (selected)="pick($event)" (goals)="openGoals($event)" />
        }
        <app-commercial-follow-up [data]="report" (changed)="refresh($event)" />
      }
    </div>
    @if (goalDialog(); as target) {
      <app-commercial-goal-dialog
        [commercialId]="target.commercialId"
        [name]="target.name"
        [targets]="target.targets"
        [month]="month()"
        [monthLabel]="monthLabel()"
        (saved)="goalDialog.set(null); refresh('Objectifs enregistrés.')"
        (cancelled)="goalDialog.set(null)"
      />
    }
  `,
})
export class CommercialDashboardPage {
  private readonly api = inject(CommercialDashboardApi);
  readonly admin = inject(SessionService).can('users.manage');
  readonly currentMonth = new Date().toISOString().slice(0, 7);
  readonly month = signal(this.currentMonth);
  readonly commercialId = signal('');
  readonly commercials = signal<readonly CommercialTeamRow[]>([]);
  readonly data = signal<CommercialSnapshot | null>(null);
  readonly loading = signal(false);
  readonly error = signal('');
  readonly success = signal('');
  readonly goalDialog = signal<GoalTarget | null>(null);
  readonly money = formatMoney;
  readonly rate = formatRate;
  private readonly requests = new Subject<{ month: string; commercialId: string }>();

  readonly monthLabel = computed(() => {
    const label = new Intl.DateTimeFormat('fr-SN', {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(new Date(this.month() + '-01T00:00:00Z'));
    return label.charAt(0).toLocaleUpperCase('fr') + label.slice(1);
  });
  readonly selectedName = computed(
    () => this.commercials().find((item) => item.commercialId === this.data()?.commercialId)?.name ?? null,
  );
  readonly goalTarget = computed<GoalTarget | null>(() => {
    const report = this.data();
    const name = this.selectedName();
    return this.admin && report?.commercialId && name
      ? { commercialId: report.commercialId, name, targets: report.targets }
      : null;
  });

  constructor() {
    // Un changement rapide de mois ou de commercial annule la demande précédente.
    this.requests
      .pipe(
        switchMap(({ month, commercialId }) =>
          this.api.dashboard(month, commercialId).pipe(
            map((data) => ({ data, error: '' })),
            catchError((error: unknown) => of({ data: null, error: errorMessage(error) })),
          ),
        ),
        takeUntilDestroyed(inject(DestroyRef)),
      )
      .subscribe(({ data, error }) => {
        this.loading.set(false);
        this.error.set(error);
        this.data.set(data);
        if (data?.team.length)
          this.commercials.set(data.team.filter((row) => row.commercialId && row.active));
      });
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.error.set('');
    this.success.set('');
    this.requests.next({ month: this.month(), commercialId: this.commercialId() });
  }

  refresh(message: string): void {
    this.load();
    this.success.set(message);
  }

  select(commercialId: string): void {
    this.commercialId.set(commercialId);
    this.load();
  }

  pick(row: CommercialTeamRow): void {
    if (row.commercialId) this.select(row.commercialId);
  }

  openGoals(row: CommercialTeamRow): void {
    if (row.commercialId)
      this.goalDialog.set({ commercialId: row.commercialId, name: row.name ?? '', targets: row.targets });
  }

  changeMonth(value: string): void {
    if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(value) || value > this.currentMonth) return;
    this.month.set(value);
    this.load();
  }
}
