import { isRecord } from '../../../core/api/api-contract';

export interface PeriodStats {
  readonly month: string;
  readonly revenue: string;
  readonly collected: string;
  readonly orders: number;
  readonly siteOrders: number;
  readonly variations: { revenue: string | null; collected: string | null; orders: string | null };
  readonly days: readonly { day: number; revenue: string; orders: number }[];
}

export interface PeriodWeek {
  readonly label: string;
  readonly startDay: number;
  readonly endDay: number;
  readonly revenue: string;
  readonly orders: number;
}

function toCents(amount: string): bigint {
  const negative = amount.startsWith('-');
  const unsigned = negative ? amount.slice(1) : amount;
  const [whole = '0', fraction = '00'] = unsigned.split('.');
  const cents = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
  return negative ? -cents : cents;
}

function fromCents(cents: bigint): string {
  const negative = cents < 0n;
  const magnitude = negative ? -cents : cents;
  return `${negative ? '-' : ''}${magnitude / 100n}.${String(magnitude % 100n).padStart(2, '0')}`;
}

export function aggregatePeriodWeeks(month: string, days: PeriodStats['days']): PeriodWeek[] {
  if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month)) throw new Error('Mois de période invalide.');
  const [yearText, monthText] = month.split('-');
  const firstWeekday = (new Date(Date.UTC(Number(yearText), Number(monthText) - 1, 1)).getUTCDay() + 6) % 7;
  const weeks: PeriodWeek[] = [];
  let currentWeekIndex = -1;
  let slice: PeriodStats['days'][number][] = [];
  const appendWeek = () => {
    const startDay = slice[0]?.day;
    const endDay = slice.at(-1)?.day;
    if (startDay === undefined || endDay === undefined) return;
    weeks.push({
      label: `${startDay}–${endDay}`,
      startDay,
      endDay,
      revenue: fromCents(slice.reduce((total, day) => total + toCents(day.revenue), 0n)),
      orders: slice.reduce((total, day) => total + day.orders, 0),
    });
  };
  for (const day of days) {
    const weekIndex = Math.floor((firstWeekday + day.day - 1) / 7);
    if (weekIndex !== currentWeekIndex) {
      appendWeek();
      slice = [];
      currentWeekIndex = weekIndex;
    }
    slice.push(day);
  }
  appendWeek();
  return weeks;
}

export function parsePeriod(value: unknown, month: string): PeriodStats {
  const invalid = (): never => {
    throw new Error('Statistiques de période invalides.');
  };
  const amount = (raw: unknown): string =>
    typeof raw === 'string' && /^-?\d+\.\d{2}$/.test(raw) ? raw : invalid();
  const count = (raw: unknown): number =>
    typeof raw === 'number' && Number.isSafeInteger(raw) && raw >= 0 ? raw : invalid();
  const variation = (raw: unknown): string | null =>
    raw === null || (typeof raw === 'string' && /^-?\d+\.\d$/.test(raw)) ? raw : invalid();
  if (
    !/^20\d{2}-(0[1-9]|1[0-2])$/.test(month) ||
    !isRecord(value) ||
    value['month'] !== month ||
    value['currency'] !== 'XOF' ||
    value['basis'] !== 'NET_ISSUED_INVOICES_AND_RECORDED_PAYMENTS' ||
    value['comparison'] !== 'PREVIOUS_CALENDAR_MONTH' ||
    !isRecord(value['variations']) ||
    !Array.isArray(value['days'])
  )
    return invalid();
  const year = Number(month.slice(0, 4));
  const selected = Number(month.slice(5));
  if (value['days'].length !== new Date(Date.UTC(year, selected, 0)).getUTCDate()) return invalid();
  const days = value['days'].map((row: unknown, index: number) => {
    if (!isRecord(row) || row['day'] !== index + 1) return invalid();
    return { day: index + 1, revenue: amount(row['revenue']), orders: count(row['orders']) };
  });
  return {
    month,
    revenue: amount(value['revenue']),
    collected: amount(value['collected']),
    orders: count(value['orders']),
    siteOrders: value['siteOrders'] === undefined ? 0 : count(value['siteOrders']),
    variations: {
      revenue: variation(value['variations']['revenue']),
      collected: variation(value['variations']['collected']),
      orders: variation(value['variations']['orders']),
    },
    days,
  };
}
