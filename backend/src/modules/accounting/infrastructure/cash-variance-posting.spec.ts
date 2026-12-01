import { ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { buildSourcePosting } from './source-posting';

describe('Comptabilisation automatique des écarts de caisse', () => {
  const session = {
    id: 'f3d8d95a-53c1-4a3f-a0e5-34350ba14302',
    closedAt: new Date('2026-01-31T12:00:00.000Z'),
    counted: new Prisma.Decimal('120.00'),
    expected: new Prisma.Decimal('100.00'),
  };
  const accounts = new Map([
    ['571000', { id: 'cash' }],
    ['658800', { id: 'shortage' }],
    ['758800', { id: 'surplus' }],
  ]);
  const tx = {
    cashSession: { findUnique: jest.fn() },
    ledgerAccount: {
      findUnique: jest.fn(({ where }: { where: { code: string } }) => accounts.get(where.code)),
    },
    ledgerJournal: { findUnique: jest.fn().mockResolvedValue({ id: 'cash-journal' }) },
  } as unknown as Prisma.TransactionClient;

  beforeEach(() => jest.clearAllMocks());

  it('débite la caisse et crédite le produit pour un excédent', async () => {
    (tx.cashSession.findUnique as jest.Mock).mockResolvedValue(session);

    await expect(buildSourcePosting(tx, 'CASH_VARIANCE', session.id)).resolves.toMatchObject({
      date: session.closedAt,
      journalId: 'cash-journal',
      lines: [
        { accountId: 'cash', debit: '20.00', credit: '0' },
        { accountId: 'surplus', debit: '0', credit: '20.00' },
      ],
    });
  });

  it('débite la charge et crédite la caisse pour un déficit', async () => {
    (tx.cashSession.findUnique as jest.Mock).mockResolvedValue({
      ...session,
      counted: new Prisma.Decimal('80.00'),
    });

    await expect(buildSourcePosting(tx, 'CASH_VARIANCE', session.id)).resolves.toMatchObject({
      lines: [
        { accountId: 'shortage', debit: '20.00', credit: '0' },
        { accountId: 'cash', debit: '0', credit: '20.00' },
      ],
    });
  });

  it('refuse une session qui n’est pas clôturée ou sans montant compté', async () => {
    (tx.cashSession.findUnique as jest.Mock).mockResolvedValue({ ...session, closedAt: null });
    await expect(buildSourcePosting(tx, 'CASH_VARIANCE', session.id)).rejects.toBeInstanceOf(
      ConflictException,
    );
  });
});
