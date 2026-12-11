import { BadRequestException, ConflictException } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { VatPaymentService } from './vat-payment.service';

const input = {
  amount: '80',
  method: 'BANK_TRANSFER' as const,
  reference: 'VIR-DGID',
  operationKey: '44444444-4444-4444-8444-444444444444',
};

function setup(history: { month: string; net: string }[]) {
  const tx = {
    $queryRaw: jest.fn().mockResolvedValue(history),
    companySettings: { findFirst: jest.fn().mockResolvedValue(null) },
    vatPayment: {
      findUnique: jest.fn().mockResolvedValue(null),
      findMany: jest.fn().mockResolvedValue([]),
      create: jest.fn(({ data }) => Promise.resolve({ id: 'versement', ...data })),
    },
    auditLog: { create: jest.fn() },
  };
  const prisma = { $transaction: jest.fn((work: (client: typeof tx) => unknown) => work(tx)) };
  return { tx, service: new VatPaymentService(prisma as unknown as PrismaService) };
}

describe('VatPaymentService', () => {
  it('records a payment up to the VAT owed for finished months', async () => {
    const { tx, service } = setup([{ month: '2020-01', net: '80.00' }]);

    await service.pay(input, 'admin');

    expect(tx.vatPayment.create).toHaveBeenCalled();
    expect(tx.auditLog.create).toHaveBeenCalled();
  });

  it('refuses to pay more than is owed, and the current month is not owed yet', async () => {
    const month = new Date().toISOString().slice(0, 7);
    const { tx, service } = setup([{ month, net: '500.00' }]);

    await expect(service.pay(input, 'admin')).rejects.toThrow(ConflictException);
    expect(tx.vatPayment.create).not.toHaveBeenCalled();
  });

  it.each([[{ ...input, amount: '0' }], [{ ...input, reference: ' ' }]])(
    'refuses an incomplete payment %#',
    async (invalid) => {
      const { service } = setup([]);

      await expect(service.pay(invalid, 'admin')).rejects.toThrow(BadRequestException);
    },
  );
});
