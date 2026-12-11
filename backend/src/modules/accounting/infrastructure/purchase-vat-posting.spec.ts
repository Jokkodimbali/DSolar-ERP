import { ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { buildSourcePosting } from './source-posting';

const money = (value: string) => new Prisma.Decimal(value);
const date = new Date('2026-03-10T10:00:00.000Z');

/** Les identifiants de compte et de journal reprennent leur code pour lire les attentes. */
function transaction(data: Record<string, unknown>, balances: Record<string, string> = {}) {
  return {
    ...data,
    ledgerAccount: {
      findMany: jest.fn(({ where }: { where: { code: { in: string[] } } }) =>
        where.code.in.map((code) => ({ id: code, code })),
      ),
    },
    ledgerJournal: { findUnique: jest.fn(({ where }: { where: { code: string } }) => ({ id: where.code })) },
    ledgerLine: {
      groupBy: jest.fn().mockResolvedValue(
        Object.entries(balances).map(([accountId, balance]) => ({
          accountId,
          _sum: {
            debit: money(balance.startsWith('-') ? '0' : balance),
            credit: money(balance.startsWith('-') ? balance.slice(1) : '0'),
          },
        })),
      ),
    },
  } as unknown as Prisma.TransactionClient;
}

const line = (accountId: string, debit: string, credit: string) => ({ accountId, debit, credit });
const found = (value: unknown) => ({ findUnique: jest.fn().mockResolvedValue(value) });

describe('Écritures SYSCOHADA des achats et de la TVA', () => {
  const invoice = {
    id: 'invoice',
    reference: 'FF-1',
    issuedAt: date,
    amount: money('708000'),
    amountHt: money('600000'),
    taxAmount: money('108000'),
    taxDeductible: true,
  };

  it('facture fournisseur : solde 408, TVA récupérable 4452, dette TTC 401', async () => {
    const tx = transaction({ supplierInvoice: found(invoice) });
    await expect(buildSourcePosting(tx, 'SUPPLIER_INVOICE', 'invoice')).resolves.toMatchObject({
      date,
      journalId: 'AC',
      lines: [
        line('408100', '600000.00', '0'),
        line('445200', '108000.00', '0'),
        line('401000', '0', '708000.00'),
      ],
    });
  });

  it('TVA non déductible : elle augmente le coût de l’achat', async () => {
    const tx = transaction({ supplierInvoice: found({ ...invoice, taxDeductible: false }) });
    const posting = await buildSourcePosting(tx, 'SUPPLIER_INVOICE', 'invoice');
    expect(posting.lines).toEqual([
      line('408100', '600000.00', '0'),
      line('601000', '108000.00', '0'),
      line('401000', '0', '708000.00'),
    ]);
  });

  it('refuse une facture fournisseur dont HT + TVA ne donne pas le TTC', async () => {
    const tx = transaction({ supplierInvoice: found({ ...invoice, amount: money('700000') }) });
    await expect(buildSourcePosting(tx, 'SUPPLIER_INVOICE', 'invoice')).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  const payment = {
    id: 'payment',
    amount: money('208000'),
    method: 'BANK_TRANSFER',
    paidAt: date,
    reversedAt: new Date('2026-03-12T10:00:00.000Z'),
  };

  it.each([
    ['BANK_TRANSFER', 'BQ', '521000'],
    ['CHEQUE', 'BQ', '521000'],
    ['CASH', 'CA', '571000'],
    ['MOBILE_MONEY', 'BQ', '552000'],
  ])('paiement fournisseur %s : débite 401 et crédite la trésorerie', async (method, journal, account) => {
    const tx = transaction({ supplierPayment: found({ ...payment, method }) });
    await expect(buildSourcePosting(tx, 'SUPPLIER_PAYMENT', 'payment')).resolves.toMatchObject({
      journalId: journal,
      lines: [line('401000', '208000.00', '0'), line(account, '0', '208000.00')],
    });
  });

  it('annulation du paiement fournisseur : écriture inverse datée de l’annulation', async () => {
    const tx = transaction({
      supplierPayment: found(payment),
      ledgerEntry: found({
        id: 'entry',
        journalId: 'BQ',
        postedAt: date,
        reversal: null,
        lines: [
          { accountId: '401000', debit: money('208000'), credit: money('0') },
          { accountId: '521000', debit: money('0'), credit: money('208000') },
        ],
      }),
    });
    await expect(buildSourcePosting(tx, 'SUPPLIER_PAYMENT_REVERSAL', 'payment')).resolves.toMatchObject({
      date: payment.reversedAt,
      reversalOfId: 'entry',
      lines: [line('401000', '0.00', '208000.00'), line('521000', '208000.00', '0.00')],
    });
  });

  it('avoir fournisseur : débite 401, crédite 408 et la TVA récupérable', async () => {
    const tx = transaction({
      supplierReturnCredit: found({
        id: 'credit',
        reference: 'AVF-1',
        amount: money('100000'),
        taxAmount: money('18000'),
        recordedAt: date,
      }),
    });
    await expect(buildSourcePosting(tx, 'SUPPLIER_CREDIT', 'credit')).resolves.toMatchObject({
      journalId: 'AC',
      lines: [
        line('401000', '118000.00', '0'),
        line('408100', '0', '100000.00'),
        line('445200', '0', '18000.00'),
      ],
    });
  });

  it('versement de TVA : solde la dette 4441 par la banque', async () => {
    const tx = transaction({
      vatPayment: found({ id: 'vat', amount: money('36000'), method: 'BANK_TRANSFER', paidAt: date }),
    });
    await expect(buildSourcePosting(tx, 'VAT_PAYMENT', 'vat')).resolves.toMatchObject({
      journalId: 'BQ',
      lines: [line('444100', '36000.00', '0'), line('521000', '0', '36000.00')],
    });
  });

  const settlement = { id: 's', month: new Date('2026-03-01T00:00:00.000Z') };

  it('liquidation avec TVA à payer : solde 4431, 445x et 4449, constate 4441', async () => {
    const tx = transaction(
      { vatSettlement: found(settlement) },
      { '443100': '-200000', '445200': '108000', '445400': '2000', '444900': '30000' },
    );
    await expect(buildSourcePosting(tx, 'VAT_SETTLEMENT', 's')).resolves.toMatchObject({
      date: new Date('2026-03-31T00:00:00.000Z'),
      journalId: 'OD',
      lines: [
        line('443100', '200000.00', '0'),
        line('445200', '0', '108000.00'),
        line('445400', '0', '2000.00'),
        line('444900', '0', '30000.00'),
        line('444100', '0', '60000.00'),
      ],
    });
  });

  it('liquidation avec crédit : le crédit est reporté au 4449', async () => {
    const tx = transaction({ vatSettlement: found(settlement) }, { '443100': '-36000', '445200': '108000' });
    const posting = await buildSourcePosting(tx, 'VAT_SETTLEMENT', 's');
    expect(posting.lines).toEqual([
      line('443100', '36000.00', '0'),
      line('445200', '0', '108000.00'),
      line('444900', '72000.00', '0'),
    ]);
  });

  it('dépense avec TVA : charge HT, 4454 et trésorerie TTC', async () => {
    const tx = transaction({
      expense: found({
        id: 'expense',
        status: 'PAID',
        paidAt: date,
        method: 'BANK_TRANSFER',
        categoryId: 'cat',
        amount: money('11800'),
        taxAmount: money('1800'),
      }),
      ledgerPostingRule: found({
        journalId: 'BQ',
        debitAccountId: '605200',
        creditAccountId: '521000',
        taxAccountId: null,
      }),
    });
    await expect(buildSourcePosting(tx, 'EXPENSE', 'expense')).resolves.toMatchObject({
      lines: [
        line('605200', '10000.00', '0'),
        line('445400', '1800.00', '0'),
        line('521000', '0', '11800.00'),
      ],
    });
  });
});
