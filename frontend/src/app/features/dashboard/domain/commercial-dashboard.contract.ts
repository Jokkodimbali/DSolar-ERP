import { isRecord } from '../../../core/api/api-contract';
import { storeId } from '../../stores/domain/store.contract';
import { formatMoney } from './dashboard.contract';
import { revenueAxis, revenueChart } from './dashboard-reports.contract';

export interface CommercialFigures {
  readonly revenue: string;
  readonly sales: number;
  readonly salesAmount: string;
  readonly collected: string;
  readonly outstanding: string;
  readonly overdue: string;
  readonly proformas: number;
  readonly converted: number;
  readonly conversionRate: number;
  readonly targets: { readonly revenue: string; readonly sales: number; readonly collected: string };
}
export type CommercialGoals = Pick<CommercialFigures, 'revenue' | 'sales' | 'collected' | 'targets'>;
export interface CommercialMonth {
  readonly month: string;
  readonly revenue: string;
  readonly collected: string;
  readonly sales: number;
}
export interface CommercialReceivable {
  readonly orderId: string;
  readonly number: string;
  readonly customerId: string;
  readonly customer: string;
  readonly phone: string | null;
  /** Responsable de la vente ; utile à l’administrateur qui regarde toute l’équipe. */
  readonly commercial: string | null;
  readonly dueAt: string | null;
  readonly overdue: boolean;
  readonly outstanding: string;
}
export interface CommercialReminder {
  readonly id: string;
  readonly customerId: string;
  readonly customer: string;
  readonly phone: string | null;
  readonly commercial: string | null;
  readonly orderId: string | null;
  readonly order: string | null;
  readonly dueAt: string;
  readonly note: string;
}
/** `commercialId` vide : ventes sans commercial responsable. */
export interface CommercialTeamRow extends CommercialFigures {
  readonly commercialId: string | null;
  readonly name: string | null;
  readonly active: boolean;
}
export interface CommercialSnapshot extends CommercialFigures {
  readonly month: string;
  readonly commercialId: string | null;
  readonly siteOrdersManaged: number;
  readonly monthly: readonly CommercialMonth[];
  readonly receivables: readonly CommercialReceivable[];
  readonly receivablesTotal: number;
  readonly reminders: readonly CommercialReminder[];
  readonly team: readonly CommercialTeamRow[];
}
export interface CommercialGoalInput {
  readonly month: string;
  readonly revenue: string;
  readonly sales: number;
  readonly collected: string;
}

function invalid(): never {
  throw new Error('Indicateurs commerciaux invalides. Rechargez la page.');
}
const record = (value: unknown) => (isRecord(value) ? value : invalid());
const list = <T>(value: unknown, parse: (row: unknown) => T): T[] =>
  Array.isArray(value) ? value.map(parse) : invalid();
const amount = (value: unknown): string =>
  typeof value === 'string' && /^-?\d+\.\d{2}$/.test(value) ? value : invalid();
const count = (value: unknown): number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : invalid();
const text = (value: unknown): string => (typeof value === 'string' && value ? value : invalid());
const textOrNull = (value: unknown): string | null => (value === null ? null : text(value));
const date = (value: unknown): string =>
  typeof value === 'string' && Number.isFinite(Date.parse(value)) ? value : invalid();
const idOrNull = (value: unknown): string | null => (value === null ? null : storeId(value));
const month = (value: unknown): string =>
  typeof value === 'string' && /^20\d{2}-(0[1-9]|1[0-2])$/.test(value) ? value : invalid();

function figures(value: Record<string, unknown>): CommercialFigures {
  const rate = value['conversionRate'];
  const targets = record(value['targets']);
  return {
    revenue: amount(value['revenue']),
    sales: count(value['sales']),
    salesAmount: amount(value['salesAmount']),
    collected: amount(value['collected']),
    outstanding: amount(value['outstanding']),
    overdue: amount(value['overdue']),
    proformas: count(value['proformas']),
    converted: count(value['converted']),
    conversionRate: typeof rate === 'number' && rate >= 0 && rate <= 100 ? rate : invalid(),
    targets: {
      revenue: amount(targets['revenue']),
      sales: count(targets['sales']),
      collected: amount(targets['collected']),
    },
  };
}

export function parseCommercialSnapshot(value: unknown): CommercialSnapshot {
  const data = record(value);
  return {
    ...figures(data),
    month: month(data['month']),
    commercialId: idOrNull(data['commercialId']),
    siteOrdersManaged: data['siteOrdersManaged'] === undefined ? 0 : count(data['siteOrdersManaged']),
    monthly: list(data['monthly'], (raw) => {
      const row = record(raw);
      return {
        month: month(row['month']),
        revenue: amount(row['revenue']),
        collected: amount(row['collected']),
        sales: count(row['sales']),
      };
    }),
    receivablesTotal: count(data['receivablesTotal']),
    receivables: list(data['receivables'], (raw) => {
      const row = record(raw);
      return {
        orderId: storeId(row['orderId']),
        number: text(row['number']),
        customerId: storeId(row['customerId']),
        customer: text(row['customer']),
        phone: textOrNull(row['phone']),
        commercial: textOrNull(row['commercial']),
        dueAt: row['dueAt'] === null ? null : date(row['dueAt']),
        overdue: row['overdue'] === true,
        outstanding: amount(row['outstanding']),
      };
    }),
    reminders: list(data['reminders'], (raw) => {
      const row = record(raw);
      return {
        id: storeId(row['id']),
        customerId: storeId(row['customerId']),
        customer: text(row['customer']),
        phone: textOrNull(row['phone']),
        commercial: textOrNull(row['commercial']),
        orderId: idOrNull(row['orderId']),
        order: textOrNull(row['order']),
        dueAt: date(row['dueAt']),
        note: text(row['note']),
      };
    }),
    team: list(data['team'], (raw) => {
      const row = record(raw);
      return {
        ...figures(row),
        commercialId: idOrNull(row['commercialId']),
        name: textOrNull(row['name']),
        active: row['active'] === true,
      };
    }),
  };
}

/** Avancement d’un objectif en pour cent, ou `null` si aucun objectif n’est fixé. */
export function goalProgress(value: string | number, target: string | number): number | null {
  const goal = Number(target);
  if (!(goal > 0)) return null;
  return Math.max(0, Math.round((Number(value) / goal) * 100));
}

/**
 * Résultats à comparer aux objectifs. Pour l’équipe, seuls comptent les commerciaux qui ont l’objectif :
 * les ventes des autres feraient croire qu’il est atteint.
 */
export function goalFigures(report: CommercialSnapshot): CommercialGoals {
  if (!report.team.length) return report;
  const withGoal = (metric: CommercialMetric) => report.team.filter((row) => Number(row.targets[metric]) > 0);
  const total = (metric: 'revenue' | 'collected') => {
    const cents = withGoal(metric).reduce((sum, row) => sum + BigInt(row[metric].replace('.', '')), 0n);
    const digits = String(cents < 0n ? -cents : cents).padStart(3, '0');
    return `${cents < 0n ? '-' : ''}${digits.slice(0, -2)}.${digits.slice(-2)}`;
  };
  return {
    revenue: total('revenue'),
    sales: withGoal('sales').reduce((sum, row) => sum + row.sales, 0),
    collected: total('collected'),
    targets: report.targets,
  };
}

/** « 71,4 % » */
export function formatRate(value: number): string {
  return String(value).replace('.', ',') + ' %';
}

/** Montant enregistré, prêt à être modifié à la main ; vide sans objectif. */
export function goalInput(value: string): string {
  if (!(Number(value) > 0)) return '';
  const [whole, cents] = value.split('.') as [string, string];
  return whole.replace(/\B(?=(\d{3})+$)/g, ' ') + (cents === '00' ? '' : ',' + cents);
}

/** « 5 000 000 » ou « 1500,50 » saisis à la main ; vide signifie aucun objectif. */
export function goalAmount(value: string): string {
  const cleaned = value.replace(/\s/g, '').replace(',', '.') || '0';
  if (!/^(?:0|[1-9]\d{0,14})(?:\.\d{1,2})?$/.test(cleaned))
    throw new Error('Saisissez un montant positif, par exemple 5 000 000.');
  return cleaned;
}

export type CommercialMetric = 'revenue' | 'collected' | 'sales';

export function commercialPlot(months: readonly CommercialMonth[], metric: CommercialMetric) {
  const labels = months.map((point) => {
    const label = new Intl.DateTimeFormat('fr-SN', { month: 'short', timeZone: 'UTC' }).format(
      new Date(point.month + '-01T00:00:00Z'),
    );
    return `${label} ${point.month.slice(2, 4)}`;
  });
  if (metric === 'sales') {
    const step = Math.ceil(Math.max(0, ...months.map((point) => point.sales)) / 4);
    return {
      axis: step ? [4, 3, 2, 1, 0].map((n) => String(n * step)) : ['', '', '', '', '0'],
      bars: months.map((point, index) => ({
        label: labels[index]!,
        amount: `${point.sales} ${point.sales > 1 ? 'ventes' : 'vente'}`,
        height: step ? (point.sales / (step * 4)) * 100 : 0,
        negative: false,
      })),
    };
  }
  const amounts = months.map((point) => point[metric]);
  return {
    axis: revenueAxis(amounts),
    bars: revenueChart(amounts).map((bar, index) => ({
      ...bar,
      label: labels[index]!,
      amount: formatMoney(amounts[index]!),
    })),
  };
}
