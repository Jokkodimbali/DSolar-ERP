import { describe, expect, it } from 'vitest';
import {
  notificationEvent,
  notificationLink,
  notificationTitle,
  parseFeed,
  parseMark,
} from './notification.contract';

const item = {
  id: 'c31ac59c-8148-4664-8745-496a9618f202',
  title: 'Magasin créé',
  action: 'STORE_CREATED',
  createdAt: '2026-11-25T12:00:00.000Z',
  read: false,
};
const feed = { enabled: true, unread: 1, items: [item] };

describe('Notifications', () => {
  it('valide le flux SSE et les données HTTP', () => {
    const parsed = { ...feed, items: [{ ...item, storeId: null, orderId: null }] };
    expect(parseFeed(feed)).toEqual(parsed);
    expect(notificationEvent('event: notifications\ndata: ' + JSON.stringify(feed))).toEqual(parsed);
    expect(notificationEvent('event: heartbeat\ndata: {}')).toBeNull();
    expect(() => parseFeed({ ...feed, unread: 0 })).toThrow();
    expect(() => parseFeed({ ...feed, enabled: false })).toThrow();
    expect(() => parseFeed({ ...feed, items: [item, item] })).toThrow();
    expect(parseMark({ marked: 1, message: 'Notification lue.' })).toBe('Notification lue.');
  });
});

describe('Destination d’une notification', () => {
  const link = (action: string, extra: { storeId?: string; orderId?: string } = {}, allowed = true) =>
    notificationLink({ action, storeId: null, orderId: null, ...extra }, () => allowed);

  it('ouvre l’écran de l’objet concerné', () => {
    expect(link('LOW_STOCK', { storeId: 's1' })).toEqual({ path: ['/stocks'], query: { storeId: 's1' } });
    expect(link('PAYMENT_RECEIVED', { orderId: 'o1' })).toEqual({
      path: ['/ventes/reglements/commande', 'o1'],
    });
    expect(link('DELIVERY_CONFIRMED', { orderId: 'o1' })).toEqual({ path: ['/ventes/commandes', 'o1'] });
    expect(link('SITE_ORDER_FOR_COMMERCIAL', { orderId: 'p1' })).toEqual({
      path: ['/ventes/proformas', 'p1'],
    });
    expect(link('TRANSFER_SHIPPED')).toEqual({ path: ['/stocks/transferts'] });
    expect(link('PAYMENT_OVERDUE', { orderId: 'o1' })).toEqual({
      path: ['/ventes/reglements/commande', 'o1'],
    });
    expect(link('CUSTOMER_REMINDER_DUE')).toEqual({ path: ['/tableau-de-bord/commercial'] });
    expect(link('CUSTOMER_COMMERCIAL_ASSIGNED')).toEqual({ path: ['/ventes/clients'] });
  });

  it('ne propose aucun lien sans droit ni objet', () => {
    expect(link('SALES_ORDER_CONFIRMED', { orderId: 'o1' }, false)).toBeNull();
    expect(link('SALES_ORDER_CONFIRMED')).toBeNull();
    expect(link('STORE_CREATED')).toBeNull();
  });
});

describe('Titre d’une notification', () => {
  it('réécrit les anciennes alertes en français courant', () => {
    expect(notificationTitle('Stock faible — Câble : 4 METRE disponible(s) à Thiès (seuil 5).')).toBe(
      'Stock faible — Câble : 4 mètres disponibles à Thiès (seuil 5).',
    );
    expect(notificationTitle('Stock faible — Pompe : 1 PIECE disponible(s) à Dakar (seuil 5).')).toBe(
      'Stock faible — Pompe : 1 pièce disponible à Dakar (seuil 5).',
    );
  });

  it('laisse les autres titres inchangés', () => {
    expect(notificationTitle('Magasin créé')).toBe('Magasin créé');
  });
});
