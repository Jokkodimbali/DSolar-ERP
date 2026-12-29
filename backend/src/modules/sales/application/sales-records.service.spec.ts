import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { SalesDocumentsService } from './sales-documents.service';
import { SalesRecordsService } from './sales-records.service';

// Le portefeuille commercial a ses propres tests : ici, l’acteur voit toutes les ventes.
jest.mock('../infrastructure/commercial-scope', () => ({
  commercialScope: () => Promise.resolve({}),
  assertCommercialOwner: () => Promise.resolve(),
}));

describe('Tickets de caisse', () => {
  it('repart à 1 le lendemain et réutilise le ticket d’une opération répétée', async () => {
    const storeId = '11111111-1111-4111-8111-111111111111';
    const saved: {
      sourceType: string;
      sourceId: string;
      businessDate: string;
      sequence: number;
      number: string;
      storeIds: string[];
    }[] = [];
    const cashTicket = {
      findUnique: jest.fn(
        async ({ where }: { where: { sourceType_sourceId: { sourceType: string; sourceId: string } } }) =>
          saved.find(
            (item) =>
              item.sourceType === where.sourceType_sourceId.sourceType &&
              item.sourceId === where.sourceType_sourceId.sourceId,
          ) ?? null,
      ),
      findFirst: jest.fn(
        async ({ where }: { where: { businessDate: string } }) =>
          saved
            .filter((item) => item.businessDate === where.businessDate)
            .sort((a, b) => b.sequence - a.sequence)[0] ?? null,
      ),
      create: jest.fn(async ({ data }: { data: (typeof saved)[number] }) => {
        saved.push(data);
        return data;
      }),
    };
    const prisma = {
      cashTicket,
      salesOrder: {
        findUnique: jest.fn(async ({ where }: { where: { id: string } }) => ({
          id: where.id,
          number: `CMD-${where.id}`,
          createdAt: new Date(where.id === 'first' ? '2026-12-24T23:59:00Z' : '2026-12-25T00:01:00Z'),
          total: new Prisma.Decimal(1200),
          customer: { name: 'Client' },
          payments: [
            {
              amount: new Prisma.Decimal(1200),
              method: 'CASH',
              receivedAt: new Date(where.id === 'first' ? '2026-12-24T23:59:00Z' : '2026-12-25T00:01:00Z'),
              receivedBy: { fullName: 'Awa Caisse' },
              reversals: [],
            },
          ],
          lines: [
            {
              storeId,
              product: { name: 'Article' },
              quantity: new Prisma.Decimal(1),
              lineTotal: new Prisma.Decimal(1200),
            },
          ],
        })),
      },
      user: {
        findUnique: jest.fn(async () => ({
          status: 'ACTIVE',
          roles: [{ roleId: 'role' }],
          fullName: 'Caissier',
        })),
      },
      store: { findMany: jest.fn(async () => [{ id: storeId }]) },
      companySettings: { findFirst: jest.fn(async () => null) },
      auditLog: { create: jest.fn(async () => ({})) },
      $executeRaw: jest.fn(async () => 1),
      $transaction: async (callback: (tx: unknown) => Promise<unknown>) => callback(prisma),
    };
    const service = new SalesRecordsService(prisma as unknown as PrismaService, {} as SalesDocumentsService);

    const first = await service.createTicket('first', 'actor');
    const second = await service.createTicket('second', 'actor');
    const repeated = await service.createTicket('first', 'actor');

    expect(first.number).toBe('TC-20261224-0001');
    expect(second.number).toBe('TC-20261225-0001');
    expect(repeated.number).toBe(first.number);
    expect(saved).toHaveLength(2);
    expect((first as unknown as { snapshot: object }).snapshot).toMatchObject({
      method: 'CASH',
      remaining: '0.00',
      cashier: 'Awa Caisse',
    });
    // Une seule ligne au journal par ticket : la réutilisation n'en ajoute pas.
    expect(prisma.auditLog.create).toHaveBeenCalledTimes(2);
    expect(prisma.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        actorId: 'actor',
        action: 'CASH_TICKET_CREATED',
        entityType: 'CashTicket',
        storeId,
        payload: expect.objectContaining({ number: first.number, sourceType: 'ORDER' }),
      }),
    });
  });

  it('signale les tickets d’opérations annulées ou contrepassées', async () => {
    const storeId = '11111111-1111-4111-8111-111111111111';
    const record = (sourceType: string, sourceId: string) => ({ sourceType, sourceId, storeIds: [storeId] });
    const prisma = {
      user: { findUnique: jest.fn(async () => ({ status: 'ACTIVE', roles: [{ roleId: 'role' }] })) },
      store: { findMany: jest.fn(async () => [{ id: storeId }]) },
      cashTicket: {
        findMany: jest.fn(async () => [
          record('PAYMENT', 'reversed'),
          record('PAYMENT', 'kept'),
          record('ORDER', 'paid-order'),
          record('ORDER', 'cancelled-order'),
          record('INVOICE', 'cancelled-invoice'),
        ]),
      },
      paymentReversal: { findMany: jest.fn(async () => [{ paymentId: 'reversed' }]) },
      salesOrder: { findMany: jest.fn(async () => [{ id: 'cancelled-order' }]) },
      invoice: { findMany: jest.fn(async () => [{ id: 'cancelled-invoice' }]) },
    };
    const service = new SalesRecordsService(prisma as unknown as PrismaService, {} as SalesDocumentsService);

    const tickets = await service.tickets('2026-12-28', 'actor');

    expect(tickets.map((ticket) => ticket.cancelled)).toEqual([true, false, false, true, true]);
  });
});

describe('Ticket imprimé seulement pour une vente entièrement payée', () => {
  const ticket = { id: 'ticket', storeIds: ['magasin'], number: 'TC-1' };
  const serviceFor = (order: { id: string; status: string; paymentStatus: string } | null) => {
    const prisma = {
      salesOrder: { findFirst: jest.fn(async () => order), findUnique: jest.fn(async () => order) },
    };
    const service = new SalesRecordsService(prisma as unknown as PrismaService, {} as SalesDocumentsService);
    const createTicket = jest.spyOn(service, 'createTicket').mockResolvedValue(ticket as never);
    return { service, createTicket };
  };

  it('rend le ticket de la commande payée du devis', async () => {
    const { service, createTicket } = serviceFor({ id: 'c', status: 'CONFIRMED', paymentStatus: 'PAID' });
    await expect(service.proformaTicket('devis', 'actor')).resolves.toEqual({ ...ticket, cancelled: false });
    expect(createTicket).toHaveBeenCalledWith('c', 'actor');
  });

  it('refuse le ticket d’un paiement partiel', async () => {
    const { service, createTicket } = serviceFor({
      id: 'c',
      status: 'CONFIRMED',
      paymentStatus: 'PARTIALLY_PAID',
    });
    await expect(service.proformaTicket('devis', 'actor')).rejects.toThrow('entièrement payée');
    await expect(service.ticketIfPaid('c', 'actor')).resolves.toBeNull();
    expect(createTicket).not.toHaveBeenCalled();
  });

  it('explique qu’un devis sans commande n’a pas encore de ticket', async () => {
    const { service, createTicket } = serviceFor(null);
    await expect(service.proformaTicket('devis', 'actor')).rejects.toThrow('pas encore de commande');
    expect(createTicket).not.toHaveBeenCalled();
  });
});
