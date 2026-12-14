import {
  Component,
  ChangeDetectionStrategy,
  inject,
  signal,
  computed,
  DestroyRef,
  effect,
  viewChild,
  viewChildren,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { finalize } from 'rxjs';
import { SessionService } from '../../auth/application/session.service';
import { DashboardApi } from '../infrastructure/dashboard.api';
import { type Overview, formatMoney } from '../domain/dashboard.contract';
import { PeriodChartComponent } from './period-chart.component';
import type { PeriodStats } from '../domain/dashboard-period.contract';
import { DashboardOperationsComponent } from './dashboard-operations.component';
import { DashboardReportComponent } from './dashboard-report.component';
import { reports } from '../domain/dashboard-reports.contract';
import { UiIconComponent } from '../../../shared/ui/ui-icon.component';
import { KpiCardComponent } from '../../../shared/ui/kpi-card.component';
import { FeedbackComponent } from '../../../shared/ui/feedback.component';
import { errorMessage } from '../../../core/api/http-error';
import { ApplicationPreferencesService } from '../../settings/application/application-preferences.service';
@Component({
  selector: 'app-dashboard-page',
  imports: [
    RouterLink,
    DashboardReportComponent,
    DashboardOperationsComponent,
    PeriodChartComponent,
    FeedbackComponent,
    KpiCardComponent,
    UiIconComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: ` <div class="dashboard-workspace" [attr.aria-busy]="loading() || periodLoading()">
    <header class="dashboard-hero">
      <div class="dashboard-hero-copy">
        <p class="dashboard-hero-kicker">Espace de pilotage</p>
        <h1>Tableau de bord</h1>
        <p class="dashboard-hero-description">
          Bonjour {{ session.user()?.nomComplet ?? '' }}. Retrouvez les repères essentiels de votre activité.
        </p>
        <div class="dashboard-hero-meta">
          <span><i aria-hidden="true"></i> Synthèse opérationnelle</span>
          <span class="dashboard-hero-period">Période analysée : {{ selectedMonthLabel() }}</span>
        </div>
      </div>
      <div class="dashboard-hero-tools">
        <div class="dashboard-date-card">
          <span class="dashboard-date-icon"><app-ui-icon name="calendar" /></span>
          <span
            ><small>Aujourd’hui</small><strong>{{ todayLabel }}</strong></span
          >
        </div>
        <label class="dashboard-period">
          <span>Période des indicateurs</span>
          <span class="dashboard-period-control">
            <app-ui-icon name="calendar" />
            <input
              #monthInput
              type="month"
              [value]="month()"
              [disabled]="periodLoading()"
              min="2000-01"
              [max]="currentMonth"
              (change)="changeMonth(monthInput.value)"
            />
          </span>
        </label>
        <button
          type="button"
          class="dashboard-refresh"
          [disabled]="loading() || periodLoading()"
          (click)="load()"
        >
          <app-ui-icon name="refresh" /> <span>Actualiser les données</span>
        </button>
      </div>
    </header>

    <div class="dashboard-feedback" aria-live="polite">
      <app-feedback [message]="loading() || periodLoading() ? 'Mise à jour des indicateurs…' : ''" />
      <app-feedback [message]="error()" kind="error" />
      <app-feedback [message]="periodError()" kind="error" />
    </div>

    <section class="dashboard-performance" aria-labelledby="dashboard-performance-title">
      <div class="dashboard-section-heading">
        <div>
          <span class="dashboard-section-kicker">Repères clés</span>
          <h2 id="dashboard-performance-title">Chiffres de la période</h2>
        </div>
        <span class="dashboard-period-label"><app-ui-icon name="calendar" /> {{ selectedMonthLabel() }}</span>
      </div>
      <div class="kpi-grid dashboard-kpi-grid">
        <app-kpi-card
          icon="trend"
          tone="green"
          label="Facturation nette"
          [value]="displayMoney(period()?.revenue)"
          [variation]="period()?.variations?.revenue ?? null"
          [description]="
            period()?.variations?.revenue != null ? 'vs mois précédent' : 'Après déduction des avoirs'
          "
        />
        <app-kpi-card
          icon="cart"
          tone="green"
          label="Commandes confirmées"
          [value]="period()?.orders ?? '—'"
          [variation]="period()?.variations?.orders ?? null"
          [description]="
            period()?.variations?.orders != null ? 'vs mois précédent' : 'Créées pendant le mois'
          "
        />
        <app-kpi-card
          icon="alert"
          tone="green"
          label="Alertes de stock"
          [value]="operations()?.alertCount() ?? '—'"
          description="Stock actuel · hors période"
        />
        <app-kpi-card
          icon="wallet"
          tone="green"
          label="Encaissements"
          [value]="displayMoney(period()?.collected)"
          [variation]="period()?.variations?.collected ?? null"
          [description]="
            period()?.variations?.collected != null ? 'vs mois précédent' : 'Net des annulations'
          "
        />
      </div>
    </section>

    <nav class="dashboard-shortcuts" aria-label="Accès rapides">
      <span class="dashboard-shortcuts-label">Accès rapides</span>
      @if (session.can('sales.manage')) {
        <a routerLink="/ventes/nouvelle"><app-ui-icon name="plus" /><span>Nouvelle vente</span><b>↗</b></a>
      }
      @if (session.can('products.read')) {
        <a routerLink="/materiel-solaire"><app-ui-icon name="box" /><span>Matériel solaire</span><b>↗</b></a>
      }
      @if (session.can('stores.read', 'inventory.read')) {
        <a routerLink="/stocks"><app-ui-icon name="layers" /><span>Vue des stocks</span><b>↗</b></a>
      }
    </nav>

    <section class="dashboard-operations-section" aria-labelledby="dashboard-operations-title">
      <div class="dashboard-section-heading dashboard-operations-heading">
        <div>
          <span class="dashboard-section-kicker">Suivi quotidien</span>
          <h2 id="dashboard-operations-title">Activité et opérations</h2>
        </div>
        <span class="dashboard-section-note">Commandes, stocks et mouvements récents</span>
      </div>
      <app-dashboard-operations>
        <app-period-chart dashboardRevenue [stats]="period()" [loading]="periodLoading()" />
        @if (activityReport; as report) {
          <app-dashboard-report dashboardActivity [definition]="report" [compact]="true" />
        }
      </app-dashboard-operations>
    </section>

    <section class="dashboard-detail-block">
      <div class="dashboard-detail-heading">
        <div>
          <span class="dashboard-section-kicker">Analyse complète</span>
          <h2>Rapports et indicateurs complémentaires</h2>
        </div>
        <button
          type="button"
          class="dashboard-report-toggle"
          [attr.aria-expanded]="showReports()"
          aria-controls="dashboard-detail-reports"
          (click)="toggleReports()"
        >
          <span>{{ showReports() ? 'Masquer les rapports' : 'Afficher les rapports' }}</span>
          <span class="dashboard-toggle-icon" [class.is-open]="showReports()"
            ><app-ui-icon name="plus"
          /></span>
        </button>
      </div>
      <section id="dashboard-detail-reports" class="dashboard-detail-reports" [hidden]="!showReports()">
        @if (showReports()) {
          @if (data(); as d) {
            <section class="panel dashboard-overview-panel">
              <div class="dashboard-report-heading">
                <div>
                  <span class="dashboard-section-kicker">Vue globale</span>
                  <h3>Ressources et activité de l’entreprise</h3>
                </div>
              </div>
              <div class="dashboard-overview-grid">
                <article>
                  <span>Magasins</span><strong>{{ d.stores }}</strong>
                </article>
                <article>
                  <span>Produits actifs</span><strong>{{ d.activeProducts }}</strong>
                </article>
                <article>
                  <span>Clients</span><strong>{{ d.customers }}</strong>
                </article>
                <article>
                  <span>Fournisseurs</span><strong>{{ d.suppliers }}</strong>
                </article>
                <article>
                  <span>Commandes confirmées</span><strong>{{ d.confirmedOrders }}</strong>
                </article>
                <article>
                  <span>Achats en attente</span><strong>{{ d.pendingPurchaseOrders }}</strong>
                </article>
                <article>
                  <span>Factures émises</span><strong>{{ d.issuedInvoices }}</strong>
                </article>
                <article>
                  <span>Facturation brute</span><strong>{{ money(d.grossInvoiced) }}</strong>
                </article>
                <article>
                  <span>Facturation nette</span><strong>{{ money(d.netInvoiced) }}</strong>
                </article>
                <article>
                  <span>Avoirs émis</span><strong>{{ money(d.creditNotes) }}</strong>
                </article>
                <article>
                  <span>Encaissements</span><strong>{{ money(d.collected) }}</strong>
                </article>
              </div>
            </section>
          }
          <div class="dashboard-reports">
            @for (report of otherReports; track report.path) {
              <app-dashboard-report [definition]="report" />
            }
          </div>
        }
      </section>
    </section>
  </div>`,
})
export class DashboardPage {
  private readonly api = inject(DashboardApi);
  private readonly destroy = inject(DestroyRef);
  private readonly preferences = inject(ApplicationPreferencesService);
  readonly data = signal<Overview | null>(null);
  readonly loading = signal(false);
  readonly error = signal('');
  readonly money = formatMoney;
  readonly session = inject(SessionService);
  readonly operations = viewChild(DashboardOperationsComponent);
  readonly reportComponents = viewChildren(DashboardReportComponent);
  readonly showReports = signal(false);
  private readonly now = new Date();
  readonly currentMonth = `${this.now.getFullYear()}-${String(this.now.getMonth() + 1).padStart(2, '0')}`;
  readonly todayLabel = new Intl.DateTimeFormat('fr-FR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(this.now);
  readonly month = signal(this.currentMonth);
  readonly selectedMonthLabel = computed(() => {
    const year = Number(this.month().slice(0, 4));
    const month = Number(this.month().slice(5, 7));
    const label = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' }).format(
      new Date(year, month - 1, 1),
    );
    return label.charAt(0).toLocaleUpperCase('fr-FR') + label.slice(1);
  });
  readonly period = signal<PeriodStats | null>(null);
  readonly periodLoading = signal(false);
  readonly periodError = signal('');
  readonly activityReport = reports.find((report) => report.path === 'recent-activity');
  readonly otherReports = reports.filter((report) => report !== this.activityReport);
  private observedTimeZone?: string;
  private refreshPeriodAfterLoad = false;
  displayMoney(value: string | null | undefined): string {
    return value === undefined || value === null ? '—' : formatMoney(value);
  }
  changeMonth(value: string): void {
    if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(value) || value > this.currentMonth || this.periodLoading()) return;
    this.month.set(value);
    this.loadPeriod();
  }

  toggleReports(): void {
    const show = !this.showReports();
    this.showReports.set(show);
    if (show && !this.data()) this.loadOverview();
  }

  private loadPeriod(): void {
    if (this.periodLoading()) return;
    this.periodLoading.set(true);
    this.periodError.set('');
    this.period.set(null);
    this.api
      .period(this.month())
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => {
          this.periodLoading.set(false);
          if (this.refreshPeriodAfterLoad) {
            this.refreshPeriodAfterLoad = false;
            this.loadPeriod();
          }
        }),
      )
      .subscribe({
        next: (value) => this.period.set(value),
        error: (error: unknown) => this.periodError.set(errorMessage(error)),
      });
  }

  constructor() {
    effect(() => {
      const timeZone = this.preferences.timeZone();
      if (this.observedTimeZone === undefined) {
        this.observedTimeZone = timeZone;
        return;
      }
      if (timeZone === this.observedTimeZone) return;
      this.observedTimeZone = timeZone;
      if (this.periodLoading()) this.refreshPeriodAfterLoad = true;
      else this.loadPeriod();
      this.reportComponents().forEach((report) => report.load());
    });
    this.load();
  }
  load(): void {
    if (this.loading()) return;
    this.loadPeriod();
    this.operations()?.loadAlerts();
    this.operations()?.loadOrders();
    for (const report of this.reportComponents()) report.load();
    if (this.showReports()) this.loadOverview();
  }

  private loadOverview(): void {
    if (this.loading()) return;
    this.loading.set(true);
    this.error.set('');
    this.api
      .overview()
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => this.loading.set(false)),
      )
      .subscribe({ next: (d) => this.data.set(d), error: (e: unknown) => this.error.set(errorMessage(e)) });
  }
}
