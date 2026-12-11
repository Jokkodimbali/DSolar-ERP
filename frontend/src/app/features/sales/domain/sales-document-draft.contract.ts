import { isRecord } from '../../../core/api/api-contract';
import { storeId } from '../../stores/domain/store.contract';
import type { LineDraft } from './proforma.contract';

export type SalesDocumentKind = 'proforma' | 'invoice' | 'delivery';

export interface SalesDocumentDraft {
  readonly version: 1;
  readonly kind: SalesDocumentKind;
  readonly savedAt: number;
  readonly step: 1 | 2;
  readonly customerId: string;
  readonly customerMode: 'existing' | 'new';
  readonly customerQuery: string;
  readonly manualCustomer: {
    readonly name: string;
    readonly taxId: string;
    readonly phone: string;
    readonly email: string;
    readonly address: string;
  };
  readonly lines: readonly LineDraft[];
  readonly installation?: string;
  readonly expiry: string;
  readonly selectedOrderId: string;
  readonly orderQuery: string;
  readonly orderPage: number;
  readonly deliveryValues: Readonly<Record<string, string>>;
}

const prefix = 'dsolar.sales-document-draft.v1';

function invalid(): never {
  throw new Error('Brouillon de document commercial invalide.');
}

function text(value: unknown, max: number): string {
  if (typeof value !== 'string' || value.length > max) return invalid();
  return value;
}

function optionalId(value: unknown): string {
  if (value === '') return '';
  try {
    return storeId(value);
  } catch {
    return invalid();
  }
}

function parseDeliveryValues(value: unknown): Record<string, string> {
  if (!isRecord(value) || Object.keys(value).length > 200) return invalid();
  return Object.fromEntries(
    Object.entries(value).map(([key, amount]) => {
      const [store, product, extra] = key.split(':');
      if (extra !== undefined) return invalid();
      const storageKey = optionalId(store) + ':' + optionalId(product);
      const input = text(amount, 24);
      if (input && !/^\d{0,15}(?:[.,]\d{0,3})?$/.test(input)) return invalid();
      return [storageKey, input];
    }),
  );
}

export function parseSalesDocumentDraft(value: unknown): SalesDocumentDraft {
  if (
    !isRecord(value) ||
    value['version'] !== 1 ||
    !['proforma', 'invoice', 'delivery'].includes(String(value['kind'])) ||
    !Number.isFinite(value['savedAt']) ||
    !Number.isInteger(value['savedAt']) ||
    ![1, 2].includes(Number(value['step'])) ||
    !['existing', 'new'].includes(String(value['customerMode'])) ||
    !Array.isArray(value['lines']) ||
    value['lines'].length > 100 ||
    !isRecord(value['manualCustomer']) ||
    !Number.isInteger(value['orderPage']) ||
    Number(value['orderPage']) < 1
  )
    return invalid();

  const manualCustomer = value['manualCustomer'];
  const lines = value['lines'].map((raw): LineDraft => {
    if (!isRecord(raw)) return invalid();
    return {
      productId: optionalId(raw['productId']),
      storeId: optionalId(raw['storeId']),
      quantity: text(raw['quantity'], 32),
      unitPrice: text(raw['unitPrice'], 32),
      discount: text(raw['discount'], 32),
      taxRate: text(raw['taxRate'], 32),
    };
  });

  return {
    version: 1,
    kind: value['kind'] as SalesDocumentKind,
    savedAt: Number(value['savedAt']),
    step: Number(value['step']) as 1 | 2,
    customerId: optionalId(value['customerId']),
    customerMode: value['customerMode'] as 'existing' | 'new',
    customerQuery: text(value['customerQuery'], 180),
    manualCustomer: {
      name: text(manualCustomer['name'], 180),
      taxId: text(manualCustomer['taxId'], 100),
      phone: text(manualCustomer['phone'], 50),
      email: text(manualCustomer['email'], 254),
      address: text(manualCustomer['address'], 500),
    },
    lines,
    installation: value['installation'] === undefined ? '' : text(value['installation'], 32),
    expiry: text(value['expiry'], 32),
    selectedOrderId: optionalId(value['selectedOrderId']),
    orderQuery: text(value['orderQuery'], 180),
    orderPage: Number(value['orderPage']),
    deliveryValues: parseDeliveryValues(value['deliveryValues']),
  };
}

export function salesDocumentDraftKey(actor: string, kind: SalesDocumentKind): string {
  return prefix + ':' + storeId(actor) + ':' + kind;
}

export function salesDocumentActiveKindKey(actor: string): string {
  return prefix + ':active:' + storeId(actor);
}
