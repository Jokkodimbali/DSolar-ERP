import { frenchQuantity, plural, unitLabel } from '../../../shared/french-units';
export const STORE_EVENTS = {
  LOW_STOCK: 'Stock disponible sous le seuil d’alerte',
  OUT_OF_STOCK: 'Produit en rupture de stock',
  STOCK_REPLENISHED: 'Stock réapprovisionné',
  GOODS_RECEIPT_CONFIRMED: 'Réception de marchandises confirmée',
  PAYMENT_RECEIVED: 'Règlement client enregistré',
  DELIVERY_CONFIRMED: 'Livraison confirmée',
  SALES_ORDER_CONFIRMED: 'Commande client confirmée',
  PAYMENT_REVERSED: 'Règlement contrepassé',
} as const;

export const TRANSFER_EVENTS = {
  TRANSFER_APPROVED: 'Transfert approuvé',
  TRANSFER_SHIPPED: 'Transfert expédié',
  TRANSFER_RECEIVED: 'Transfert réceptionné',
  TRANSFER_CLOSED_WITH_DISCREPANCY: 'Écart constaté lors du transfert',
} as const;

export const ADMIN_EVENTS = {
  ...STORE_EVENTS,
  ...TRANSFER_EVENTS,
  EXPENSE_CREATED: 'Nouvelle dépense à traiter',
  LEDGER_ENTRY_REVERSED: 'Écriture comptable contrepassée',
} as const;

export function notificationTitle(action: string, payload?: unknown): string {
  const title = Object.entries(ADMIN_EVENTS).find(([key]) => key === action)?.[1] ?? 'Opération interne';
  if (
    (action === 'LOW_STOCK' || action === 'OUT_OF_STOCK' || action === 'STOCK_REPLENISHED') &&
    payload !== null &&
    typeof payload === 'object' &&
    !Array.isArray(payload)
  ) {
    const data = payload as Record<string, unknown>;
    if (
      typeof data['productName'] === 'string' &&
      typeof data['storeName'] === 'string' &&
      typeof data['available'] === 'string' &&
      typeof data['unit'] === 'string' &&
      (typeof data['threshold'] === 'number' || typeof data['threshold'] === 'string')
    ) {
      const quantity = data['available'];
      const availability = `${frenchQuantity(quantity)} ${unitLabel(data['unit'], quantity)} ${plural(quantity, 'disponible')} à ${data['storeName']}`;
      if (action === 'STOCK_REPLENISHED')
        return `Stock réapprovisionné — ${data['productName']} : ${availability}.`;
      if (action === 'OUT_OF_STOCK')
        return `Rupture de stock — ${data['productName']} à ${data['storeName']}.`;
      return `Stock faible — ${data['productName']} : ${availability} (seuil ${data['threshold']}).`;
    }
  }
  return title;
}
