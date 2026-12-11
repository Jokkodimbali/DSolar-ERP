import { ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PostingLine } from '../domain/ledger-policy';

export type SourcePosting = {
  date: Date;
  description: string;
  journalId: string;
  lines: PostingLine[];
  reversalOfId?: string;
};

/** Comptes système et journal d’une écriture, désignés par leur code SYSCOHADA. */
export async function chart(tx: Prisma.TransactionClient, journalCode: string, codes: string[]) {
  const [accounts, journal] = await Promise.all([
    tx.ledgerAccount.findMany({ where: { code: { in: codes } }, select: { id: true, code: true } }),
    tx.ledgerJournal.findUnique({ where: { code: journalCode } }),
  ]);
  const ids = new Map(accounts.map((account) => [account.code, account.id]));
  if (!journal || codes.some((code) => !ids.has(code)))
    throw new ConflictException('Référentiel comptable automatique indisponible.');
  return { journalId: journal.id, account: (code: string) => ids.get(code)! };
}

export const debit = (accountId: string, amount: Prisma.Decimal): PostingLine => ({
  accountId,
  debit: amount.toFixed(2),
  credit: '0',
});

export const credit = (accountId: string, amount: Prisma.Decimal): PostingLine => ({
  accountId,
  debit: '0',
  credit: amount.toFixed(2),
});
