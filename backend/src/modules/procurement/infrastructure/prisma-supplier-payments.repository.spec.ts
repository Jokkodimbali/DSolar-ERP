import { ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { PrismaSupplierPaymentsRepository } from './prisma-supplier-payments.repository';

const supplierId = '11111111-1111-4111-8111-111111111111';
const actorId = '22222222-2222-4222-8222-222222222222';
const invoiceId = '33333333-3333-4333-8333-333333333333';
const operationKey = '44444444-4444-4444-8444-444444444444';
const sessionId = '55555555-5555-4555-8555-555555555555';
const money = (value: number) => new Prisma.Decimal(value);

function setup(options: { paid?: number; opening?: number } = {}) {
  const tx = {
    supplierPayment: {
      findUnique: jest.fn().mockResolvedValue(null),
      findFirst: jest.fn(),
      create: jest.fn(({ data }) => Promise.resolve({ id: 'paiement', ...data })),
      update: jest.fn(({ data }) => Promise.resolve({ id: 'paiement', ...data })),
    },
    supplierInvoice: {
      findMany: jest.fn().mockResolvedValue([
        {
          id: invoiceId,
          reference: 'F-1',
          issuedAt: new Date('2026-11-01T00:00:00.000Z'),
          uploadedAt: new Date('2026-11-01T10:00:00.000Z'),
          amount: money(11800),
          payments: options.paid ? [{ amount: money(options.paid), reversedAt: null }] : [],
        },
      ]),
    },
    supplierReturnCredit: {
      aggregate: jest.fn().mockResolvedValue({ _sum: { amount: null, taxAmount: null } }),
    },
    $queryRaw: jest.fn(),
    cashSession: {
      findFirst: jest.fn().mockResolvedValue({
        id: sessionId,
        opening: money(options.opening ?? 100000),
        register: { storeId: 'magasin' },
      }),
    },
    cashMovement: {
      aggregate: jest.fn().mockResolvedValue({ _sum: { amount: null } }),
      create: jest.fn(({ data }) => Promise.resolve({ id: 'mouvement', ...data })),
    },
    auditLog: { create: jest.fn().mockResolvedValue({}) },
  };
  const prisma = { $transaction: jest.fn((work: (client: typeof tx) => unknown) => work(tx)) };
  return { tx, repository: new PrismaSupplierPaymentsRepository(prisma as unknown as PrismaService) };
}

describe('PrismaSupplierPaymentsRepository', () => {
  it('takes a cash payment out of the open cash session', async () => {
    const { tx, repository } = setup();

    await repository.pay(
      supplierId,
      invoiceId,
      { amount: '5000', method: 'CASH', sessionId, operationKey },
      actorId,
    );

    expect(tx.cashMovement.create.mock.calls[0][0].data.amount.toFixed(2)).toBe('-5000.00');
    expect(tx.supplierPayment.create.mock.calls[0][0].data).toEqual(
      expect.objectContaining({ invoiceId, method: 'CASH', cashMovementId: 'mouvement', paidBy: actorId }),
    );
  });

  it('never pays more than what remains on the invoice', async () => {
    const { tx, repository } = setup({ paid: 10000 });

    await expect(
      repository.pay(
        supplierId,
        invoiceId,
        { amount: '1801', method: 'BANK_TRANSFER', reference: 'VIR-1', operationKey },
        actorId,
      ),
    ).rejects.toThrow(ConflictException);
    expect(tx.supplierPayment.create).not.toHaveBeenCalled();
  });

  it('refuses a cash payment when the drawer does not hold enough', async () => {
    const { tx, repository } = setup({ opening: 100 });

    await expect(
      repository.pay(
        supplierId,
        invoiceId,
        { amount: '5000', method: 'CASH', sessionId, operationKey },
        actorId,
      ),
    ).rejects.toThrow('Solde de caisse insuffisant');
    expect(tx.supplierPayment.create).not.toHaveBeenCalled();
  });

  it('requires a bank reference and refuses a cash session for a transfer', async () => {
    const { repository } = setup();

    await expect(
      repository.pay(
        supplierId,
        invoiceId,
        { amount: '100', method: 'BANK_TRANSFER', operationKey },
        actorId,
      ),
    ).rejects.toThrow(ConflictException);
  });

  it('puts the money back in the register when a cash payment is reversed', async () => {
    const { tx, repository } = setup();
    tx.supplierPayment.findFirst.mockResolvedValue({
      id: 'paiement',
      amount: money(5000),
      method: 'CASH',
      reversedAt: null,
      cashMovement: { id: 'sortie', session: { registerId: 'caisse' } },
    });

    await repository.reverse(supplierId, invoiceId, 'paiement', 'Saisie en double', actorId);

    const movement = tx.cashMovement.create.mock.calls[0][0].data;
    expect([movement.amount.toFixed(2), movement.reversalOfId]).toEqual(['5000.00', 'sortie']);
    expect(tx.supplierPayment.update.mock.calls[0][0].data).toEqual(
      expect.objectContaining({
        reversalReason: 'Saisie en double',
        reversedBy: actorId,
        reversalMovementId: 'mouvement',
      }),
    );
  });
});
