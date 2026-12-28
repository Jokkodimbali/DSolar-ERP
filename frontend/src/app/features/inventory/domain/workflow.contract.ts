import { isRecord } from '../../../core/api/api-contract';
import { storeId } from '../../stores/domain/store.contract';
import { quantityInput, quantityMilliunits } from './stock.contract';

const invalid = (): never => {
  throw new Error('Données de stock invalides.');
};
const text = (value: unknown): string => (typeof value === 'string' && value.trim() ? value : invalid());
const date = (value: unknown): string => {
  const raw = text(value);
  return Number.isFinite(Date.parse(raw)) ? raw : invalid();
};
const quantity = (value: unknown): string => quantityInput(text(value));
const record = (value: unknown): Record<string, unknown> => (isRecord(value) ? value : invalid());
const array = (value: unknown): unknown[] => (Array.isArray(value) ? value : invalid());
const count = (value: unknown): number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : invalid();
const amount = (value: unknown, scale: number): string => {
  if (typeof value !== 'string' || !new RegExp(`^(0|[1-9]\\d{0,15})(\\.\\d{1,${scale}})?$`).test(value))
    return invalid();
  return value;
};
const transferStatuses = [
  'DRAFT',
  'APPROVED',
  'SHIPPED',
  'RECEIVED',
  'CLOSED_WITH_DISCREPANCY',
  'CANCELLED',
] as const;
const countStatuses = ['DRAFT', 'VALIDATED', 'CANCELLED'] as const;
export const labels: Record<string, string> = {
  DRAFT: 'Brouillon',
  APPROVED: 'Approuvé',
  SHIPPED: 'Expédié',
  RECEIVED: 'Réceptionné',
  CLOSED_WITH_DISCREPANCY: 'Clôturé avec écarts',
  CANCELLED: 'Annulé',
  VALIDATED: 'Validé',
  CREATED: 'Création',
  RECEIPT: 'Réception',
};
function status<T extends string>(value: unknown, allowed: readonly T[]): T {
  const match = allowed.find((item) => item === value);
  return match ?? invalid();
}
export function parseTransfer(value: unknown) {
  const row = record(value);
  return {
    id: storeId(row['id']),
    number: text(row['number']),
    status: status(row['status'], transferStatuses),
    originId: storeId(row['originId']),
    destinationId: storeId(row['destinationId']),
    origin: text(record(row['origin'])['name']),
    originStatus: status(record(row['origin'])['status'], ['ACTIVE', 'INACTIVE'] as const),
    destination: text(record(row['destination'])['name']),
    destinationStatus: status(record(row['destination'])['status'], ['ACTIVE', 'INACTIVE'] as const),
    createdAt: date(row['createdAt']),
  };
}
export function parseTransferDetail(value: unknown) {
  const row = record(value);
  const events = array(row['events']).map((raw) => {
    const event = record(raw);
    return { id: storeId(event['id']), action: text(event['action']), createdAt: date(event['createdAt']) };
  });
  const rawEventPagination =
    row['eventPagination'] === undefined
      ? { page: 1, limit: 20, total: events.length, pages: Math.ceil(events.length / 20) }
      : record(row['eventPagination']);
  const eventPage = count(rawEventPagination['page']);
  const eventLimit = count(rawEventPagination['limit']);
  const eventTotal = count(rawEventPagination['total']);
  const eventPages = count(rawEventPagination['pages']);
  if (
    eventPage < 1 ||
    eventLimit < 1 ||
    eventLimit > 100 ||
    eventPages !== Math.ceil(eventTotal / eventLimit) ||
    events.length > eventLimit
  )
    return invalid();
  return {
    ...parseTransfer(row),
    lines: array(row['lines']).map((raw) => {
      const line = record(raw);
      const product = record(line['product']);
      const transferred = quantity(line['quantity']);
      const received = quantity(line['receivedQuantity']);
      const damaged = quantity(line['damagedQuantity']);
      const missing = quantity(line['missingQuantity']);
      if (
        quantityMilliunits(received) + quantityMilliunits(damaged) + quantityMilliunits(missing) >
        quantityMilliunits(transferred)
      )
        return invalid();
      return {
        id: storeId(line['id']),
        productId: storeId(line['productId']),
        name: text(product['name']),
        sku: text(product['sku']),
        unit: text(product['unit']),
        quantity: transferred,
        received,
        damaged,
        missing,
      };
    }),
    events,
    eventPagination: { page: eventPage, limit: eventLimit, total: eventTotal, pages: eventPages },
  };
}
export function parseCount(value: unknown) {
  const row = record(value);
  return {
    id: storeId(row['id']),
    storeId: storeId(row['storeId']),
    status: status(row['status'], countStatuses),
    startedAt: date(row['startedAt']),
    validatedAt: row['validatedAt'] === null ? null : date(row['validatedAt']),
  };
}
export function parseCountDetail(value: unknown) {
  const row = record(value);
  const lines = array(row['lines']).map((raw) => {
    const line = record(raw);
    const product = record(line['product']);
    return {
      productId: storeId(line['productId']),
      name: text(product['name']),
      sku: text(product['sku']),
      unit: text(product['unit']),
      expected: quantity(line['expected']),
      unitCost: line['unitCost'] === null ? null : amount(line['unitCost'], 6),
      costSource:
        line['costSource'] === null
          ? null
          : status(line['costSource'], ['PERIOD_CMP', 'CURRENT_CMP', 'OPENING_IMPORT'] as const),
      costEffectiveAt: line['costEffectiveAt'] === null ? null : date(line['costEffectiveAt']),
      expectedValue: line['expectedValue'] === null ? null : amount(line['expectedValue'], 2),
      counted: line['counted'] === null ? null : quantity(line['counted']),
      countedValue: line['countedValue'] === null ? null : amount(line['countedValue'], 2),
      reason: line['reason'] === null ? '' : text(line['reason']),
    };
  });
  const pagination =
    row['pagination'] === undefined
      ? { page: 1, limit: Math.max(lines.length, 1), total: lines.length, pages: 1 }
      : record(row['pagination']);
  const totalLines = count(row['totalLines'] ?? pagination['total']);
  const countedLines = count(row['countedLines'] ?? lines.filter((line) => line.counted !== null).length);
  const linePage = count(pagination['page']);
  const linePages = count(pagination['pages']);
  const lineLimit = count(pagination['limit']);
  // `null` : le serveur masque les coûts aux comptes qui ne gèrent pas le stock.
  const valuation = row['valuation'] === null ? null : record(row['valuation']);
  const expectedValue = valuation && amount(valuation['expectedValue'], 2);
  const countedValue = valuation && amount(valuation['countedValue'], 2);
  const unpricedLines = valuation && count(valuation['unpricedLines']);
  if (
    linePage < 1 ||
    lineLimit < 1 ||
    lineLimit > 100 ||
    pagination['total'] !== totalLines ||
    linePages !== Math.ceil(totalLines / lineLimit) ||
    lines.length > lineLimit ||
    countedLines > totalLines ||
    (unpricedLines ?? 0) > totalLines
  )
    return invalid();
  return {
    ...parseCount(row),
    lines,
    totalLines,
    countedLines,
    expectedValue,
    countedValue,
    unpricedLines,
    linePage,
    linePages: Math.max(1, linePages),
  };
}
export function parsePage<T>(value: unknown, parse: (row: unknown) => T) {
  const row = record(value);
  const p = record(row['pagination']);
  const page = count(p['page']),
    limit = count(p['limit']),
    total = count(p['total']),
    pages = count(p['pages']);
  const items = array(row['items']).map(parse);
  if (page < 1 || limit < 1 || limit > 100 || pages !== Math.ceil(total / limit) || items.length > limit)
    return invalid();
  return { page, limit, total, pages, items };
}
export function parseId(value: unknown): string {
  return storeId(record(value)['id']);
}
export type Transfer = ReturnType<typeof parseTransferDetail>;
export type CountSession = ReturnType<typeof parseCountDetail>;
export interface TransferInput {
  number: string;
  originId: string;
  destinationId: string;
  lines: { productId: string; quantity: string }[];
}
export interface ReceiptInput {
  operationKey: string;
  finalize: boolean;
  lines: { lineId: string; received: string; damaged: string; missing: string }[];
}
export interface CountInput {
  productId: string;
  counted: string;
  reason?: string;
}

export function parsePendingReceipt(value: unknown): ReceiptInput {
  const row = record(value);
  if (typeof row['finalize'] !== 'boolean') return invalid();
  const lines = array(row['lines']).map((raw) => {
    const line = record(raw);
    return {
      lineId: storeId(line['lineId']),
      received: quantity(line['received']),
      damaged: quantity(line['damaged']),
      missing: quantity(line['missing']),
    };
  });
  if (!lines.length || lines.length > 100 || new Set(lines.map((line) => line.lineId)).size !== lines.length)
    return invalid();
  return { operationKey: storeId(row['operationKey']), finalize: row['finalize'], lines };
}
