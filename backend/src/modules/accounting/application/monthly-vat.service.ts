import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';

const cents = (value: { toFixed(digits: number): string } | null) => {
  if (!value) return 0n;
  const [whole, fraction] = value.toFixed(2).split('.');
  return BigInt(whole) * 100n + BigInt(fraction);
};
const money = (value: bigint) =>
  `${value < 0n ? '-' : ''}${(value < 0n ? -value : value) / 100n}.${String((value < 0n ? -value : value) % 100n).padStart(2, '0')}`;

@Injectable()
export class MonthlyVatService {
  constructor(private readonly prisma: PrismaService) {}

  async statement(month: string) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))
      throw new BadRequestException('La période doit être au format AAAA-MM.');
    const [year, monthNumber] = month.split('-').map(Number);
    const start = new Date(Date.UTC(year, monthNumber - 1, 1));
    const end = new Date(Date.UTC(year, monthNumber, 1));
    const issuedAt = { gte: start, lt: end };
    const [invoices, creditNotes, supplierInvoices, expensesWithoutTax, returnsWithoutTax] =
      await Promise.all([
        this.prisma.invoice.findMany({
          where: { status: 'ISSUED', issuedAt },
          select: {
            id: true,
            number: true,
            issuedAt: true,
            totalHt: true,
            totalTax: true,
            totalTtc: true,
            lines: { select: { taxRate: true, taxAmount: true, lineTotal: true } },
            customer: { select: { name: true, taxId: true } },
          },
          orderBy: { issuedAt: 'asc' },
        }),
        this.prisma.creditNote.findMany({
          where: { issuedAt },
          select: {
            id: true,
            number: true,
            issuedAt: true,
            taxAmount: true,
            invoice: { select: { number: true } },
          },
          orderBy: { issuedAt: 'asc' },
        }),
        this.prisma.supplierInvoice.findMany({
          where: { issuedAt },
          select: {
            id: true,
            reference: true,
            issuedAt: true,
            amount: true,
            amountHt: true,
            taxAmount: true,
            taxDeductible: true,
            supplier: { select: { name: true, taxId: true } },
          },
          orderBy: { issuedAt: 'asc' },
        }),
        this.prisma.expense.count({ where: { status: 'PAID', paidAt: issuedAt } }),
        this.prisma.supplierReturn.count({ where: { status: 'CONFIRMED', confirmedAt: issuedAt } }),
      ]);
    const collected = invoices.reduce((sum, row) => sum + cents(row.totalTax), 0n);
    const rates = { exemptHt: 0n, standardHt: 0n, standardVat: 0n, unsupported: 0 };
    for (const invoice of invoices) {
      for (const line of invoice.lines) {
        const ht = cents(line.lineTotal) - cents(line.taxAmount);
        if (line.taxRate.eq(0)) rates.exemptHt += ht;
        else if (line.taxRate.eq(18)) {
          rates.standardHt += ht;
          rates.standardVat += cents(line.taxAmount);
        } else rates.unsupported++;
      }
    }
    const credited = creditNotes.reduce((sum, row) => sum + cents(row.taxAmount), 0n);
    const deductible = supplierInvoices.reduce(
      (sum, row) => sum + (row.taxDeductible && row.supplier.taxId ? cents(row.taxAmount) : 0n),
      0n,
    );
    const net = collected - credited - deductible;
    const missingSupplierTax = supplierInvoices.filter((row) => row.taxAmount === null).length;
    const missingCreditTax = creditNotes.filter((row) => row.taxAmount === null).length;
    const missingSupplierTaxId = supplierInvoices.filter((row) => !row.supplier.taxId).length;
    return {
      month,
      complete:
        missingSupplierTax === 0 &&
        missingCreditTax === 0 &&
        missingSupplierTaxId === 0 &&
        expensesWithoutTax === 0 &&
        returnsWithoutTax === 0 &&
        rates.unsupported === 0,
      warnings: [
        ...(rates.unsupported
          ? [
              `${rates.unsupported} ligne(s) de facture avec un taux autre que 0 % ou 18 % : vérification requise.`,
            ]
          : []),
        ...(missingSupplierTax
          ? [
              `${missingSupplierTax} facture(s) fournisseur sans détail de TVA : non incluses dans la déduction.`,
            ]
          : []),
        ...(missingSupplierTaxId
          ? [
              `${missingSupplierTaxId} facture(s) fournisseur avec NINEA absent : vérifier les données du fournisseur.`,
            ]
          : []),
        ...(missingCreditTax
          ? [`${missingCreditTax} avoir(s) sans détail de TVA : vérifier les écritures avant déclaration.`]
          : []),
        ...(expensesWithoutTax
          ? [
              `${expensesWithoutTax} dépense(s) payée(s) sans ventilation de TVA : vérifier les justificatifs.`,
            ]
          : []),
        ...(returnsWithoutTax
          ? [
              `${returnsWithoutTax} retour(s) fournisseur confirmé(s) sans ventilation de TVA : vérifier les avoirs fournisseurs.`,
            ]
          : []),
      ],
      totals: {
        collected: money(collected),
        credited: money(credited),
        deductible: money(deductible),
        payable: money(net > 0n ? net : 0n),
        credit: money(net < 0n ? -net : 0n),
        net: money(net),
      },
      rates: {
        exemptHt: money(rates.exemptHt),
        standardHt: money(rates.standardHt),
        standardVat: money(rates.standardVat),
      },
      sales: invoices.map((row) => ({
        id: row.id,
        reference: row.number,
        issuedAt: row.issuedAt,
        customer: row.customer.name,
        customerTaxId: row.customer.taxId,
        ht: row.totalHt.toFixed(2),
        vat: row.totalTax.toFixed(2),
        ttc: row.totalTtc.toFixed(2),
      })),
      creditNotes: creditNotes.map((row) => ({
        id: row.id,
        reference: row.number,
        invoice: row.invoice.number,
        issuedAt: row.issuedAt,
        vat: row.taxAmount?.toFixed(2) ?? null,
      })),
      purchases: supplierInvoices.map((row) => ({
        id: row.id,
        reference: row.reference,
        issuedAt: row.issuedAt,
        supplier: row.supplier.name,
        supplierTaxId: row.supplier.taxId,
        ht: row.amountHt?.toFixed(2) ?? null,
        vat: row.taxAmount?.toFixed(2) ?? null,
        ttc: row.amount?.toFixed(2) ?? null,
        deductible: row.taxDeductible && !!row.supplier.taxId,
      })),
    };
  }
}
