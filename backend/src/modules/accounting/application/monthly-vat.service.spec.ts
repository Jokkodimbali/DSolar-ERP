import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { MonthlyVatService } from './monthly-vat.service';

describe('MonthlyVatService', () => {
  it('affiche un crédit et signale les taux historiques hors 0 % et 18 %', async () => {
    const prisma = {
      invoice: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'sale-legacy',
            number: 'FAC-OLD',
            issuedAt: new Date('2026-12-05'),
            totalHt: new Prisma.Decimal('100'),
            totalTax: new Prisma.Decimal('10'),
            totalTtc: new Prisma.Decimal('110'),
            customer: { name: 'Client', taxId: null },
            lines: [
              {
                taxRate: new Prisma.Decimal('10'),
                taxAmount: new Prisma.Decimal('10'),
                lineTotal: new Prisma.Decimal('110'),
              },
            ],
          },
        ]),
      },
      creditNote: { findMany: jest.fn().mockResolvedValue([]) },
      supplierInvoice: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'purchase',
            reference: 'ACH',
            issuedAt: new Date('2026-12-06'),
            amountHt: new Prisma.Decimal('100'),
            taxAmount: new Prisma.Decimal('18'),
            amount: new Prisma.Decimal('118'),
            taxDeductible: true,
            supplier: { name: 'Fournisseur', taxId: 'NINEA' },
          },
        ]),
      },
      expense: { count: jest.fn().mockResolvedValue(0) },
      supplierReturn: { count: jest.fn().mockResolvedValue(0) },
    };
    const result = await new MonthlyVatService(prisma as unknown as PrismaService).statement('2026-12');
    expect(result.totals).toMatchObject({ net: '-8.00', payable: '0.00', credit: '8.00' });
    expect(result.complete).toBe(false);
    expect(result.warnings.join(' ')).toContain('autre que 0 % ou 18 %');
  });

  it('calcule la TVA mensuelle sur les factures émises, les avoirs et les achats déductibles', async () => {
    const invoice = {
      id: 'sale-1',
      number: 'FAC-1',
      issuedAt: new Date('2026-12-05'),
      totalHt: new Prisma.Decimal('1000.00'),
      totalTax: new Prisma.Decimal('180.00'),
      totalTtc: new Prisma.Decimal('1180.00'),
      customer: { name: 'Client', taxId: null },
      lines: [
        {
          taxRate: new Prisma.Decimal('18'),
          taxAmount: new Prisma.Decimal('180'),
          lineTotal: new Prisma.Decimal('1180'),
        },
        {
          taxRate: new Prisma.Decimal('0'),
          taxAmount: new Prisma.Decimal('0'),
          lineTotal: new Prisma.Decimal('50'),
        },
      ],
    };
    const credit = {
      id: 'credit-1',
      number: 'AV-1',
      issuedAt: new Date('2026-12-06'),
      taxAmount: new Prisma.Decimal('30.00'),
      invoice: { number: 'FAC-1' },
    };
    const purchase = (id: string, deductible: boolean) => ({
      id,
      reference: id,
      issuedAt: new Date('2026-12-07'),
      amountHt: new Prisma.Decimal('100.00'),
      taxAmount: new Prisma.Decimal('18.00'),
      amount: new Prisma.Decimal('118.00'),
      taxDeductible: deductible,
      supplier: { name: 'Fournisseur', taxId: 'NINEA-001' },
    });
    const prisma = {
      invoice: { findMany: jest.fn().mockResolvedValue([invoice]) },
      creditNote: { findMany: jest.fn().mockResolvedValue([credit]) },
      supplierInvoice: {
        findMany: jest.fn().mockResolvedValue([purchase('ACH-1', true), purchase('ACH-2', false)]),
      },
      expense: { count: jest.fn().mockResolvedValue(0) },
      supplierReturn: { count: jest.fn().mockResolvedValue(0) },
    };
    const result = await new MonthlyVatService(prisma as unknown as PrismaService).statement('2026-12');

    expect(result.totals).toEqual({
      collected: '180.00',
      credited: '30.00',
      deductible: '18.00',
      payable: '132.00',
      credit: '0.00',
      net: '132.00',
    });
    expect(result.rates).toEqual({ exemptHt: '50.00', standardHt: '1000.00', standardVat: '180.00' });
    expect(result.purchases.map((row) => row.deductible)).toEqual([true, false]);
    expect(prisma.invoice.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { status: 'ISSUED', issuedAt: { gte: new Date('2026-12-01'), lt: new Date('2027-01-01') } },
      }),
    );
  });
});
