import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { formatMoney } from '../domain/dashboard.contract';
import { aggregatePeriodWeeks, type PeriodStats } from '../domain/dashboard-period.contract';
import { revenueAxis, revenueChart } from '../domain/dashboard-reports.contract';
import { plural } from '../../../shared/ui/plural.pipe';

@Component({
  selector: 'app-period-chart',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './period-chart.component.html',
})
export class PeriodChartComponent {
  readonly stats = input<PeriodStats | null>(null);
  readonly loading = input(false);
  readonly mode = signal<'revenue' | 'orders'>('revenue');
  readonly weeks = computed(() => {
    const stats = this.stats();
    return stats ? aggregatePeriodWeeks(stats.month, stats.days) : [];
  });
  readonly periodLabel = computed(() => {
    const month = this.stats()?.month;
    if (!month) return '—';
    const label = new Intl.DateTimeFormat('fr-SN', {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(new Date(`${month}-01T00:00:00Z`));
    return label.charAt(0).toLocaleUpperCase('fr') + label.slice(1);
  });
  readonly summaryValue = computed(() => {
    const stats = this.stats();
    if (!stats) return '—';
    return this.mode() === 'revenue'
      ? formatMoney(stats.revenue)
      : `${stats.orders} commande${stats.orders > 1 ? 's' : ''}`;
  });

  readonly plot = computed(() => {
    const weeks = this.weeks();
    if (this.mode() === 'revenue') {
      const amounts = weeks.map((week) => week.revenue);
      return {
        axis: revenueAxis(amounts),
        bars: revenueChart(amounts).map((bar, index) => ({
          ...bar,
          label: weeks[index]?.label ?? bar.label,
        })),
      };
    }
    const maximum = weeks.reduce((max, week) => Math.max(max, week.orders), 0);
    const step = Math.ceil(maximum / 4);
    const peak = step * 4;
    return {
      axis: peak ? [4, 3, 2, 1, 0].map((n) => String(n * step)) : ['', '', '', '', '0'],
      bars: weeks.map((week) => ({
        label: week.label,
        amount: String(week.orders) + ' ' + plural(week.orders, 'commande'),
        height: peak ? (week.orders / peak) * 100 : 0,
        negative: false,
      })),
    };
  });
  readonly empty = computed(() => this.plot().bars.every((bar) => bar.height === 0));
}
