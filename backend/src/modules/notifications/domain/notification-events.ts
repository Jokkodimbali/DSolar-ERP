import { francs } from '../../../shared/french-money';
import { frenchQuantity, plural, unitLabel } from '../../../shared/french-units';
export const STORE_EVENTS = {
  LOW_STOCK: 'Stock disponible sous le seuil d’alerte',
  OUT_OF_STOCK: 'Produit en rupture de stock',
  STOCK_REPLENISHED: 'Stock réapprovisionné',
  GOODS_RECEIPT_CONFIRMED: 'Réception de marchandises confirmée',
} as const;

/** Vie d’une vente : l’administrateur voit tout, un commercial seulement son portefeuille. */
export const SALES_EVENTS = {
  PAYMENT_RECEIVED: 'Règlement client enregistré',
  DELIVERY_CONFIRMED: 'Livraison confirmée',
  SALES_ORDER_CONFIRMED: 'Commande client confirmée',
  PAYMENT_REVERSED: 'Règlement contrepassé',
  PAYMENT_OVERDUE: 'Échéance de paiement dépassée',
} as const;

/** Adressées au seul commercial concerné. */
export const PERSONAL_EVENTS = {
  CUSTOMER_REMINDER_DUE: 'Relance client à faire',
  CUSTOMER_COMMERCIAL_ASSIGNED: 'Nouveau client dans votre portefeuille',
  COMMERCIAL_GOAL_UPDATED: 'Vos objectifs du mois ont été fixés',
  SITE_ORDER_FOR_COMMERCIAL: 'Nouvelle commande du site',
} as const;

export const TRANSFER_EVENTS = {
  TRANSFER_APPROVED: 'Transfert approuvé',
  TRANSFER_SHIPPED: 'Transfert expédié',
  TRANSFER_RECEIVED: 'Transfert réceptionné',
  TRANSFER_CLOSED_WITH_DISCREPANCY: 'Écart constaté lors du transfert',
} as const;

export const ADMIN_EVENTS = {
  ...STORE_EVENTS,
  ...SALES_EVENTS,
  ...TRANSFER_EVENTS,
  SITE_ORDER_RECEIVED: 'Nouvelle commande du site',
  EXPENSE_CREATED: 'Nouvelle dépense à traiter',
  LEDGER_ENTRY_REVERSED: 'Écriture comptable contrepassée',
} as const;

export const NOTIFICATION_TITLES: Readonly<Record<string, string>> = { ...ADMIN_EVENTS, ...PERSONAL_EVENTS };

/** Client, numéro et montant : de quoi agir sans ouvrir la notification. */
function salesTitle(action: string, title: string, payload: unknown): string {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return title;
  const data = payload as Record<string, unknown>;
  const text = (key: string) => (typeof data[key] === 'string' && data[key] ? data[key] : null);
  const amount = text('amount') ?? text('outstanding');
  const month = action === 'COMMERCIAL_GOAL_UPDATED' ? text('month')?.split('-').reverse().join('/') : null;
  const details = [
    text('customer'),
    text('number'),
    amount && /^-?\d+(\.\d+)?$/.test(amount) ? francs(Number(amount).toFixed(2)) : null,
    text('note'),
    month,
  ].filter(Boolean);
  return details.length ? `${title} — ${details.join(' · ')}` : title;
}

export function notificationTitle(action: string, payload?: unknown): string {
  const title = NOTIFICATION_TITLES[action] ?? 'Opération interne';
  if (action in SALES_EVENTS || action in PERSONAL_EVENTS || action === 'SITE_ORDER_RECEIVED')
    return salesTitle(action, title, payload);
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
