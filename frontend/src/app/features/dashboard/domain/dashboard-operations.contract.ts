import { isRecord } from '../../../core/api/api-contract';
import { storeId } from '../../stores/domain/store.contract';
import { formatMoney } from './dashboard.contract';

export interface StockAlert {
  readonly productId: string;
  readonly name: string;
  readonly sku: string;
  readonly unit: string;
  readonly available: string;
  readonly severity: 'OUT_OF_STOCK' | 'LOW_STOCK';
}
export interface StoreAlerts {
  readonly storeId: string;
  readonly storeName: string;
  readonly threshold: string;
  readonly criticalCount: number;
  readonly pagination: {
    readonly page: number;
    readonly limit: number;
    readonly total: number;
    readonly pages: number;
  };
  readonly items: readonly StockAlert[];
}
export interface RecentOrder {
  readonly id: string;
  readonly number: string;
  readonly customerName: string;
  readonly total: string;
  readonly status: string;
  readonly paymentStatus: string;
  readonly createdAt: string | null;
}

function invalid(): never {
  throw new Error('Données opérationnelles invalides.');
}

function text(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) return invalid();
  return value;
}

export function parseAlerts(value: unknown, id: string, name: string): StoreAlerts {
  const pagination = isRecord(value) ? value['pagination'] : undefined;
  if (
    !isRecord(value) ||
    value['storeId'] !== id ||
    typeof value['threshold'] !== 'string' ||
    !/^(?:0|[1-9]\d{0,6})(?:\.\d{1,3})?$/.test(value['threshold']) ||
    !Array.isArray(value['items']) ||
    !isRecord(pagination) ||
    !Number.isSafeInteger(pagination['page']) ||
    !Number.isSafeInteger(pagination['limit']) ||
    !Number.isSafeInteger(pagination['total']) ||
    !Number.isSafeInteger(pagination['pages']) ||
    (pagination['page'] as number) < 1 ||
    (pagination['limit'] as number) < 1 ||
    (pagination['limit'] as number) > 100 ||
    (pagination['total'] as number) < 0 ||
    (pagination['pages'] as number) !==
      Math.ceil((pagination['total'] as number) / (pagination['limit'] as number)) ||
    (pagination['page'] as number) > Math.max(1, pagination['pages'] as number) ||
    value['items'].length > (pagination['limit'] as number) ||
    !Number.isSafeInteger(value['criticalCount']) ||
    (value['criticalCount'] as number) < 0 ||
    (value['criticalCount'] as number) > (pagination['total'] as number)
  )
    return invalid();
  const total = pagination['total'] as number;
  const limit = pagination['limit'] as number;
  const page = pagination['page'] as number;
  const expectedItems = total === 0 ? 0 : Math.min(limit, Math.max(0, total - (page - 1) * limit));
  if (value['items'].length !== expectedItems) return invalid();
  const items = value['items'].map((item: unknown): StockAlert => {
    if (!isRecord(item) || item['storeId'] !== id) return invalid();
    const severity = item['severity'];
    if (severity !== 'OUT_OF_STOCK' && severity !== 'LOW_STOCK') return invalid();
    const available = text(item['available']);
    if (!/^-?\d+(?:\.\d{1,3})?$/.test(available)) return invalid();
    return {
      productId: storeId(item['productId']),
      name: text(item['name']),
      sku: text(item['sku']),
      unit: text(item['unit']),
      available,
      severity,
    };
  });
  if (new Set(items.map((item) => item.productId)).size !== items.length) return invalid();
  return {
    storeId: id,
    storeName: name,
    threshold: value['threshold'],
    criticalCount: value['criticalCount'] as number,
    pagination: {
      page,
      limit,
      total,
      pages: pagination['pages'] as number,
    },
    items,
  };
}

const orderStatuses: Record<string, string> = {
  DRAFT: 'Brouillon',
  CONFIRMED: 'Confirmée',
  PARTIALLY_DELIVERED: 'Partiellement livrée',
  DELIVERED: 'Livrée',
  CANCELLED: 'Annulée',
};
const paymentStatuses: Record<string, string> = {
  UNPAID: 'Impayée',
  PARTIALLY_PAID: 'Partiellement payée',
  PAID: 'Payée',
};

export function parseRecentOrders(value: unknown, limit = 5): RecentOrder[] {
  if (
    !Number.isSafeInteger(limit) ||
    limit < 1 ||
    limit > 100 ||
    !isRecord(value) ||
    !Array.isArray(value['items'])
  )
    return invalid();
  return value['items'].slice(0, limit).flatMap((item: unknown): RecentOrder[] => {
    if (!isRecord(item)) return [];
    let id: string;
    try {
      id = storeId(item['id']);
    } catch {
      return [];
    }
    const orderStatus = item['status'];
    const paymentStatus = item['paymentStatus'];
    const customer = isRecord(item['customer']) ? item['customer']['name'] : item['customerName'];
    const amount = item['total'];
    const createdAt =
      typeof item['createdAt'] === 'string' && Number.isFinite(Date.parse(item['createdAt']))
        ? item['createdAt']
        : null;
    let total = '—';
    if (typeof amount === 'string' || (typeof amount === 'number' && Number.isFinite(amount))) {
      try {
        total = formatMoney(String(amount));
      } catch {
        total = '—';
      }
    }
    return [
      {
        id,
        number: typeof item['number'] === 'string' && item['number'].trim() ? item['number'] : '—',
        customerName: typeof customer === 'string' && customer.trim() ? customer : '—',
        total,
        status: typeof orderStatus === 'string' ? (orderStatuses[orderStatus] ?? 'Autre') : 'Autre',
        paymentStatus:
          typeof paymentStatus === 'string' ? (paymentStatuses[paymentStatus] ?? 'Autre') : 'Autre',
        createdAt,
      },
    ];
  });
}
