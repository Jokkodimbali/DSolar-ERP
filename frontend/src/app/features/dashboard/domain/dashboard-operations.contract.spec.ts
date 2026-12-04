import { describe, expect, it } from 'vitest';
import { parseAlerts, parseRecentOrders } from './dashboard-operations.contract';

const id = 'c31ac59c-8148-4664-8745-496a9618f202';
const product = {
  storeId: id,
  productId: id,
  name: 'Panneau',
  sku: 'PV-01',
  unit: 'u',
  available: '2.500',
  severity: 'LOW_STOCK',
};

describe('Contrats opérationnels du tableau de bord', () => {
  it('respecte le périmètre et les quantités renvoyés par le serveur', () => {
    const response = {
      storeId: id,
      threshold: '5',
      criticalCount: 0,
      pagination: { page: 1, limit: 20, total: 1, pages: 1 },
      items: [product],
    };
    expect(parseAlerts(response, id, 'Dakar').items[0]?.available).toBe('2.500');
    expect(() => parseAlerts(response, 'autre', 'Dakar')).toThrow();
    expect(() =>
      parseAlerts(
        { ...response, pagination: { ...response.pagination, total: 2 }, items: [product, product] },
        id,
        'Dakar',
      ),
    ).toThrow();
    expect(
      parseAlerts(
        {
          ...response,
          pagination: { ...response.pagination, total: 0, pages: 0 },
          items: [],
        },
        id,
        'Dakar',
      ).items,
    ).toEqual([]);
  });

  it('affiche le montant exact et distingue le statut du paiement de celui de la commande', () => {
    const order = {
      id,
      number: 'CMD-01',
      customer: { name: 'Client CI' },
      total: '9007199254740993.01',
      status: 'CONFIRMED',
      paymentStatus: 'UNPAID',
      createdAt: '2026-11-25T12:00:00.000Z',
    };
    const result = parseRecentOrders({ items: [order] })[0];
    expect(result?.total).toBe('9\u202f007\u202f199\u202f254\u202f740\u202f993,01 FCFA');
    expect(result?.customerName).toBe('Client CI');
    expect(result?.status).toBe('Confirmée');
    expect(result?.paymentStatus).toBe('Impayée');
    expect(parseRecentOrders({ items: [{ ...order, paymentStatus: 'UNKNOWN' }] })[0]?.paymentStatus).toBe(
      'Autre',
    );
    expect(parseRecentOrders({ items: [] })).toEqual([]);
  });

  it('garde les cinq commandes les plus récentes si le serveur renvoie une page plus grande', () => {
    const order = {
      id,
      number: 'CMD-01',
      customer: { name: 'Client CI' },
      total: '1250.00',
      status: 'CONFIRMED',
      paymentStatus: 'UNPAID',
      createdAt: '2026-12-04T12:00:00.000Z',
    };

    const result = parseRecentOrders({
      items: Array.from({ length: 20 }, (_, index) => ({
        ...order,
        id: id.replace(/.$/, String(index % 10)),
        number: `CMD-${index}`,
      })),
    });

    expect(result).toHaveLength(5);
    expect(result[0]?.number).toBe('CMD-0');
    expect(result[4]?.number).toBe('CMD-4');
  });

  it('conserve une commande quand des informations secondaires sont absentes ou inconnues', () => {
    const result = parseRecentOrders({
      items: [
        {
          id,
          number: 123,
          customer: {},
          total: 'montant invalide',
          status: 'IN_PROGRESS',
          paymentStatus: null,
          createdAt: 'date invalide',
        },
      ],
    })[0];

    expect(result).toMatchObject({
      id,
      number: '—',
      customerName: '—',
      total: '—',
      status: 'Autre',
      paymentStatus: 'Autre',
      createdAt: null,
    });
  });
});
