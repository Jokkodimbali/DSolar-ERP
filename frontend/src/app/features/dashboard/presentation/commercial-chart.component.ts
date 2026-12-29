import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import {
  commercialPlot,
  type CommercialMetric,
  type CommercialMonth,
} from '../domain/commercial-dashboard.contract';

const METRICS: ReadonlyArray<{ key: CommercialMetric; label: string; title: string }> = [
  { key: 'revenue', label: 'Facturation', title: 'Évolution du chiffre d’affaires' },
  { key: 'collected', label: 'Encaissements', title: 'Évolution des encaissements' },
  { key: 'sales', label: 'Ventes', title: 'Évolution des ventes' },
];

@Component({
  selector: 'app-commercial-chart',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="panel period-panel">
      <div class="period-chart-heading">
        <div class="period-chart-title">
          <span class="dashboard-section-kicker">SIX DERNIERS MOIS</span>
          <h2>{{ current().title }}</h2>
        </div>
        <div class="chart-segments" role="group" aria-label="Indicateur du graphique">
          @for (item of metrics; track item.key) {
            <button type="button" [attr.aria-pressed]="metric() === item.key" (click)="metric.set(item.key)">
              {{ item.label }}
            </button>
          }
        </div>
      </div>
      <div
        class="revenue-chart"
        aria-hidden="true"
        [style.grid-template-columns]="'repeat(' + plot().bars.length + ', minmax(0, 1fr))'"
      >
        <div class="chart-grid">
          @for (tick of plot().axis; track $index) {
            <div class="chart-tick">
              <span>{{ tick }}</span>
            </div>
          }
        </div>
        @if (empty()) {
          <p class="chart-empty muted">Aucune activité sur cette période.</p>
        }
        @for (bar of plot().bars; track bar.label) {
          <div class="revenue-column">
            <div
              class="revenue-track"
              [class.negative]="bar.negative"
              [attr.title]="bar.label + ' : ' + bar.amount"
            >
              <div class="revenue-positive">
                @if (!bar.negative) {
                  <div class="revenue-bar" [style.height.%]="bar.height"></div>
                }
              </div>
              <div class="revenue-negative">
                @if (bar.negative) {
                  <div class="revenue-bar" [style.height.%]="bar.height"></div>
                }
              </div>
            </div>
            <span>{{ bar.label }}</span>
          </div>
        }
      </div>
      <details class="period-values">
        <summary class="report-values">Détail par mois</summary>
        <div class="ui-table" role="region" aria-label="Détail par mois" tabindex="0">
          <table>
            <thead>
              <tr>
                <th scope="col">Mois</th>
                <th scope="col">{{ current().label }}</th>
              </tr>
            </thead>
            <tbody>
              @for (bar of plot().bars; track bar.label) {
                <tr>
                  <td>{{ bar.label }}</td>
                  <td>{{ bar.amount }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      </details>
    </section>
  `,
})
export class CommercialChartComponent {
  readonly months = input.required<readonly CommercialMonth[]>();
  readonly metrics = METRICS;
  readonly metric = signal<CommercialMetric>('revenue');
  readonly current = computed(() => METRICS.find((item) => item.key === this.metric())!);
  readonly plot = computed(() => commercialPlot(this.months(), this.metric()));
  readonly empty = computed(() => this.plot().bars.every((bar) => bar.height === 0));
}
