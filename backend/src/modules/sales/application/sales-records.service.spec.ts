import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { SalesDocumentsService } from './sales-documents.service';
import { SalesRecordsService } from './sales-records.service';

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

    const first = await service.createTicket('ORDER', 'first', 'actor');
    const second = await service.createTicket('ORDER', 'second', 'actor');
    const repeated = await service.createTicket('ORDER', 'first', 'actor');

    expect(first.number).toBe('TC-20261224-0001');
    expect(second.number).toBe('TC-20261225-0001');
    expect(repeated.number).toBe(first.number);
    expect(saved).toHaveLength(2);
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

    expect(tickets.map((ticket) => ticket.cancelled)).toEqual([true, false, true, true]);
  });

  it('attribue le ticket de règlement à la personne qui a encaissé', async () => {
    const storeId = '11111111-1111-4111-8111-111111111111';
    const amount = new Prisma.Decimal(500);
    const prisma = {
      cashTicket: {
        findUnique: jest.fn(async () => null),
        findFirst: jest.fn(async () => null),
        create: jest.fn(async ({ data }: { data: unknown }) => data),
      },
      payment: {
        findUnique: jest.fn(async () => ({
          amount,
          method: 'CASH',
          receivedAt: new Date('2026-12-28T10:00:00Z'),
          receivedBy: { fullName: 'Awa Caisse' },
          order: {
            number: 'CMD-1',
            total: amount,
            customer: { name: 'Client' },
            lines: [{ storeId, product: { name: 'Article' }, quantity: amount, lineTotal: amount }],
          },
        })),
      },
      user: {
        findUnique: jest.fn(async () => ({
          status: 'ACTIVE',
          roles: [{ roleId: 'role' }],
          fullName: 'Administrateur',
        })),
      },
      store: { findMany: jest.fn(async () => [{ id: storeId }]) },
      companySettings: { findFirst: jest.fn(async () => null) },
      auditLog: { create: jest.fn(async () => ({})) },
      $executeRaw: jest.fn(async () => 1),
      $transaction: async (callback: (tx: unknown) => Promise<unknown>) => callback(prisma),
    };
    const service = new SalesRecordsService(prisma as unknown as PrismaService, {} as SalesDocumentsService);

    const ticket = await service.createTicket('PAYMENT', 'payment', 'admin');

    expect((ticket.snapshot as { cashier: string }).cashier).toBe('Awa Caisse');
  });

  it('enregistre la TVA et le reste à payer au moment du règlement', async () => {
    const storeId = '11111111-1111-4111-8111-111111111111';
    const money = (value: number) => new Prisma.Decimal(value);
    const receivedAt = new Date('2026-12-28T10:00:00Z');
    const prisma = {
      cashTicket: {
        findUnique: jest.fn(async () => null),
        findFirst: jest.fn(async () => null),
        create: jest.fn(async ({ data }: { data: unknown }) => data),
      },
      payment: {
        findUnique: jest.fn(async () => ({
          installmentNumber: 1,
          amount: money(1000),
          method: 'CASH',
          receivedAt,
          order: {
            number: 'CMD-1',
            total: money(2360),
            customer: { name: 'Client' },
            payments: [
              { installmentNumber: 1, amount: money(1000), reversals: [] },
              // Encaissé après ce ticket : n'entre pas dans son reste à payer.
              { installmentNumber: 2, amount: money(1360), reversals: [] },
            ],
            lines: [
              {
                storeId,
                product: { name: 'Article' },
                quantity: money(2),
                unitPrice: money(1000),
                discount: money(0),
                lineTotal: money(2360),
              },
            ],
          },
        })),
      },
      user: {
        findUnique: jest.fn(async () => ({ status: 'ACTIVE', roles: [{ roleId: 'r' }], fullName: 'Awa' })),
      },
      store: { findMany: jest.fn(async () => [{ id: storeId }]) },
      companySettings: { findFirst: jest.fn(async () => null) },
      auditLog: { create: jest.fn(async () => ({})) },
      $executeRaw: jest.fn(async () => 1),
      $transaction: async (callback: (tx: unknown) => Promise<unknown>) => callback(prisma),
    };
    const service = new SalesRecordsService(prisma as unknown as PrismaService, {} as SalesDocumentsService);

    const ticket = await service.createTicket('PAYMENT', 'payment', 'actor');

    expect(ticket.snapshot).toMatchObject({ totalTax: '360.00', remaining: '1360.00' });
  });

  it('déduit du reste à payer les avoirs émis avant le règlement', async () => {
    const storeId = '11111111-1111-4111-8111-111111111111';
    const money = (value: number) => new Prisma.Decimal(value);
    const receivedAt = new Date('2026-12-28T10:00:00Z');
    const prisma = {
      cashTicket: {
        findUnique: jest.fn(async () => null),
        findFirst: jest.fn(async () => null),
        create: jest.fn(async ({ data }: { data: unknown }) => data),
      },
      payment: {
        findUnique: jest.fn(async () => ({
          installmentNumber: 1,
          amount: money(1000),
          method: 'CASH',
          receivedAt,
          order: {
            number: 'CMD-1',
            total: money(2360),
            invoices: [
              {
                creditNotes: [
                  { amount: money(360), issuedAt: new Date('2026-12-28T09:00:00Z') },
                  // Émis après ce ticket : n'entre pas dans son reste à payer.
                  { amount: money(100), issuedAt: new Date('2026-12-28T11:00:00Z') },
                ],
              },
            ],
            customer: { name: 'Client' },
            payments: [
              { installmentNumber: 1, amount: money(1000), reversals: [] },
              // Encaissé après ce ticket : n'entre pas dans son reste à payer.
              { installmentNumber: 2, amount: money(1360), reversals: [] },
            ],
            lines: [
              {
                storeId,
                product: { name: 'Article' },
                quantity: money(2),
                unitPrice: money(1000),
                discount: money(0),
                lineTotal: money(2360),
              },
            ],
          },
        })),
      },
      user: {
        findUnique: jest.fn(async () => ({ status: 'ACTIVE', roles: [{ roleId: 'r' }], fullName: 'Awa' })),
      },
      store: { findMany: jest.fn(async () => [{ id: storeId }]) },
      companySettings: { findFirst: jest.fn(async () => null) },
      auditLog: { create: jest.fn(async () => ({})) },
      $executeRaw: jest.fn(async () => 1),
      $transaction: async (callback: (tx: unknown) => Promise<unknown>) => callback(prisma),
    };
    const service = new SalesRecordsService(prisma as unknown as PrismaService, {} as SalesDocumentsService);

    const ticket = await service.createTicket('PAYMENT', 'payment', 'actor');

    expect(ticket.snapshot).toMatchObject({ credited: '360.00', remaining: '1000.00' });
  });
});

describe('Ticket imprimé depuis un devis validé', () => {
  const ticket = { id: 'ticket', storeIds: ['magasin'], number: 'TC-1' };
  const serviceFor = (order: { id: string; status: string } | null) => {
    const prisma = { salesOrder: { findFirst: jest.fn(async () => order) } };
    const service = new SalesRecordsService(prisma as unknown as PrismaService, {} as SalesDocumentsService);
    const createTicket = jest.spyOn(service, 'createTicket').mockResolvedValue(ticket as never);
    return { service, createTicket };
  };

  it('rend le ticket de la commande du devis', async () => {
    const { service, createTicket } = serviceFor({ id: 'commande', status: 'CONFIRMED' });
    await expect(service.proformaTicket('devis', 'actor')).resolves.toEqual({ ...ticket, cancelled: false });
    expect(createTicket).toHaveBeenCalledWith('ORDER', 'commande', 'actor');
  });

  it('signale une commande annulée', async () => {
    const { service } = serviceFor({ id: 'commande', status: 'CANCELLED' });
    await expect(service.proformaTicket('devis', 'actor')).resolves.toMatchObject({ cancelled: true });
  });

  it('explique qu’un devis sans commande n’a pas encore de ticket', async () => {
    const { service, createTicket } = serviceFor(null);
    await expect(service.proformaTicket('devis', 'actor')).rejects.toThrow('pas encore de commande');
    expect(createTicket).not.toHaveBeenCalled();
  });
});
