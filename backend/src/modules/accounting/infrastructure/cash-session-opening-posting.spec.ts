import { ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { buildSourcePosting } from './source-posting';

describe('Comptabilisation du fond initial de caisse', () => {
  const session = {
    id: 'f3d8d95a-53c1-4a3f-a0e5-34350ba14302',
    registerId: 'f4d8d95a-53c1-4a3f-a0e5-34350ba14303',
    openedAt: new Date('2026-01-31T12:00:00.000Z'),
    opening: new Prisma.Decimal('120.00'),
    register: { name: 'Caisse Passy' },
  };
  const accounts = new Map([
    ['571000', { id: 'cash' }],
    ['471000', { id: 'suspense' }],
  ]);
  const tx = {
    cashSession: { findUnique: jest.fn(), findFirst: jest.fn() },
    ledgerAccount: {
      findUnique: jest.fn(({ where }: { where: { code: string } }) => accounts.get(where.code)),
    },
    ledgerJournal: { findUnique: jest.fn().mockResolvedValue({ id: 'cash-journal' }) },
  } as unknown as Prisma.TransactionClient;

  beforeEach(() => jest.clearAllMocks());

  it('comptabilise le premier fond ou son augmentation depuis la session précédente', async () => {
    (tx.cashSession.findUnique as jest.Mock).mockResolvedValue(session);
    (tx.cashSession.findFirst as jest.Mock).mockResolvedValue({ counted: new Prisma.Decimal('100.00') });

    await expect(buildSourcePosting(tx, 'CASH_SESSION_OPENING', session.id)).resolves.toMatchObject({
      date: session.openedAt,
      journalId: 'cash-journal',
      lines: [
        { accountId: 'cash', debit: '20.00', credit: '0' },
        { accountId: 'suspense', debit: '0', credit: '20.00' },
      ],
    });
  });

  it('ne republie pas un fond reconduit sans variation', async () => {
    (tx.cashSession.findUnique as jest.Mock).mockResolvedValue(session);
    (tx.cashSession.findFirst as jest.Mock).mockResolvedValue({ counted: session.opening });

    await expect(buildSourcePosting(tx, 'CASH_SESSION_OPENING', session.id)).rejects.toBeInstanceOf(
      ConflictException,
    );
  });
});
