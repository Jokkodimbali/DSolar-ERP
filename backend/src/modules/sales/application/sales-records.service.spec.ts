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
  });
});
