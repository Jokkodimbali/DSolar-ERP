import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { aggregateCents, moneyText } from '../domain/ledger-policy';
import { vatDueBefore, vatPosition } from '../domain/vat-position';
import { companyToday } from '../infrastructure/ledger-context';
import { loadVatHistory } from '../infrastructure/vat-history';
import { plural } from '../../../shared/french-units';

const cents = (value: { toFixed(digits: number): string } | null) =>
  value ? aggregateCents(value.toFixed(2)) : 0n;
const money = moneyText;

const expenseSelect = {
  id: true,
  description: true,
  reference: true,
  paidAt: true,
  endedAt: true,
  amount: true,
  taxAmount: true,
} as const;

export type MonthlyVatStatement = Awaited<ReturnType<MonthlyVatService['statement']>>;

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
    const [invoices, creditNotes, supplierInvoices] = await Promise.all([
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
    ]);
    const [paidExpenses, refundedExpenses, supplierCredits, returnsWithoutCredit] = await Promise.all([
      this.prisma.expense.findMany({
        where: { taxAmount: { gt: 0 }, paidAt: issuedAt },
        select: expenseSelect,
        orderBy: { paidAt: 'asc' },
      }),
      this.prisma.expense.findMany({
        where: { taxAmount: { gt: 0 }, status: 'REFUNDED', endedAt: issuedAt },
        select: expenseSelect,
        orderBy: { endedAt: 'asc' },
      }),
      this.prisma.supplierReturnCredit.findMany({
        where: { recordedAt: issuedAt },
        select: { id: true, reference: true, recordedAt: true, amount: true, taxAmount: true },
        orderBy: { recordedAt: 'asc' },
      }),
      this.prisma.supplierReturn.count({
        where: { status: 'CONFIRMED', confirmedAt: issuedAt, credit: null },
      }),
    ]);
    const [history, payments, today] = await Promise.all([
      loadVatHistory(this.prisma, end),
      this.prisma.vatPayment.findMany({ orderBy: [{ paidAt: 'desc' }, { id: 'desc' }] }),
      companyToday(this.prisma),
    ]);
    const currentMonth = today.toISOString().slice(0, 7);
    const allHistory = currentMonth > month ? await loadVatHistory(this.prisma, today) : history;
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
    const deductibleInvoices = supplierInvoices.reduce(
      (sum, row) => sum + (row.taxDeductible ? cents(row.taxAmount) : 0n),
      0n,
    );
    const expenses = [
      ...paidExpenses.map((row) => ({ row, date: row.paidAt, sign: 1n })),
      ...refundedExpenses.map((row) => ({ row, date: row.endedAt, sign: -1n })),
    ];
    const deductibleExpenses = expenses.reduce(
      (sum, item) => sum + item.sign * cents(item.row.taxAmount),
      0n,
    );
    const supplierCredited = supplierCredits.reduce((sum, row) => sum + cents(row.taxAmount), 0n);
    const deductible = deductibleInvoices + deductibleExpenses - supplierCredited;
    const position = vatPosition(
      [...history.filter((row) => row.month !== month), { month, net: collected - credited - deductible }],
      month,
    );
    const paid = payments.reduce((sum, row) => sum + cents(row.amount), 0n);
    const outstanding = vatDueBefore(allHistory, currentMonth) - paid;
    const missingSupplierTax = supplierInvoices.filter((row) => row.taxAmount === null).length;
    const missingCreditTax = creditNotes.filter((row) => row.taxAmount === null).length;
    const missingSupplierTaxId = supplierInvoices.filter((row) => !row.supplier.taxId).length;
    return {
      month,
      complete:
        missingSupplierTax === 0 &&
        missingCreditTax === 0 &&
        missingSupplierTaxId === 0 &&
        returnsWithoutCredit === 0 &&
        rates.unsupported === 0,
      warnings: [
        ...(rates.unsupported
          ? [
              `${rates.unsupported} ${plural(rates.unsupported, 'ligne')} de facture avec un taux autre que 0 % ou 18 % : vérification requise.`,
            ]
          : []),
        ...(missingSupplierTax
          ? [
              `${missingSupplierTax} ${plural(missingSupplierTax, 'facture')} fournisseur sans détail de TVA : montant non compris dans la déduction.`,
            ]
          : []),
        ...(missingSupplierTaxId
          ? [
              `${missingSupplierTaxId} ${plural(missingSupplierTaxId, 'facture')} fournisseur avec NINEA absent : vérifier les données du fournisseur.`,
            ]
          : []),
        ...(missingCreditTax
          ? [
              `${missingCreditTax} ${plural(missingCreditTax, 'avoir')} sans détail de TVA : vérifier les écritures avant déclaration.`,
            ]
          : []),
        ...(returnsWithoutCredit
          ? [
              `${returnsWithoutCredit} ${plural(returnsWithoutCredit, 'retour')} fournisseur sans avoir : la TVA sera régularisée à la saisie de l’avoir.`,
            ]
          : []),
      ],
      totals: {
        collected: money(collected),
        credited: money(credited),
        deductible: money(deductible),
        deductibleInvoices: money(deductibleInvoices),
        deductibleExpenses: money(deductibleExpenses),
        supplierCredits: money(supplierCredited),
        previousCredit: money(position.previousCredit),
        payable: money(position.payable),
        credit: money(position.credit),
        net: money(position.net),
      },
      due: {
        outstanding: money(outstanding > 0n ? outstanding : 0n),
        payments: payments.map((row) => ({
          id: row.id,
          amount: row.amount.toFixed(2),
          method: row.method,
          reference: row.reference,
          paidAt: row.paidAt,
        })),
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
        deductible: row.taxDeductible,
      })),
      expenses: expenses.map(({ row, date, sign }) => ({
        id: `${row.id}${sign < 0n ? '-remboursement' : ''}`,
        reference: row.reference ?? row.description,
        description: sign < 0n ? `Remboursement : ${row.description}` : row.description,
        issuedAt: date,
        ttc: money(sign * cents(row.amount)),
        vat: money(sign * cents(row.taxAmount)),
      })),
      supplierCredits: supplierCredits.map((row) => ({
        id: row.id,
        reference: row.reference,
        issuedAt: row.recordedAt,
        ht: row.amount.toFixed(2),
        vat: row.taxAmount.toFixed(2),
      })),
    };
  }
}
