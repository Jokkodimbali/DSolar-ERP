import { ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma, type PaymentMethod } from '@prisma/client';
import { chart, credit, debit, SourcePosting } from './posting-support';
import { paymentAccountCode } from './system-accounting';

type PurchaseSource = 'SUPPLIER_INVOICE' | 'SUPPLIER_PAYMENT' | 'SUPPLIER_CREDIT' | 'VAT_PAYMENT';

export const treasuryJournal = (method: PaymentMethod) =>
  method === 'CASH' ? 'CA' : method === 'OTHER' ? 'OD' : 'BQ';

/** Sépare la TVA récupérable d’une dépense réglée TTC : charge HT, 4454, trésorerie TTC. */
export async function withDeductibleVat(
  tx: Prisma.TransactionClient,
  posting: SourcePosting,
  total: Prisma.Decimal,
  tax: Prisma.Decimal,
): Promise<SourcePosting> {
  if (tax.gte(total)) throw new ConflictException('TVA de la dépense supérieure à son montant.');
  const [vat] = await tx.ledgerAccount.findMany({
    where: { code: { in: ['445400'] } },
    select: { id: true, code: true },
  });
  if (!vat) throw new ConflictException('Compte de TVA récupérable indisponible.');
  const [charge, ...others] = posting.lines;
  return { ...posting, lines: [debit(charge.accountId, total.minus(tax)), debit(vat.id, tax), ...others] };
}

async function supplierInvoice(tx: Prisma.TransactionClient, id: string): Promise<SourcePosting> {
  const item = await tx.supplierInvoice.findUnique({ where: { id } });
  if (!item) throw new NotFoundException('Facture fournisseur introuvable.');
  const { amount, amountHt, taxAmount } = item;
  if (!amount || !amountHt || !taxAmount || amount.lte(0) || !amountHt.plus(taxAmount).eq(amount))
    throw new ConflictException('Facture fournisseur avec HT, TVA et TTC cohérents requise.');
  const { journalId, account } = await chart(tx, 'AC', ['408100', '445200', '601000', '401000']);
  // La marchandise est déjà en achats par la réception (408) ; la facture constate la dette.
  // Une TVA non déductible n’est pas récupérable : elle augmente le coût d’achat.
  const taxAccount = account(item.taxDeductible ? '445200' : '601000');
  return {
    date: item.issuedAt,
    description: 'Facture fournisseur ' + item.reference,
    journalId,
    lines: [
      ...(amountHt.gt(0) ? [debit(account('408100'), amountHt)] : []),
      ...(taxAmount.gt(0) ? [debit(taxAccount, taxAmount)] : []),
      credit(account('401000'), amount),
    ],
  };
}

async function supplierPayment(tx: Prisma.TransactionClient, id: string): Promise<SourcePosting> {
  const item = await tx.supplierPayment.findUnique({ where: { id } });
  if (!item) throw new NotFoundException('Paiement fournisseur introuvable.');
  const treasury = paymentAccountCode(item.method, 'expense');
  const { journalId, account } = await chart(tx, treasuryJournal(item.method), ['401000', treasury]);
  return {
    date: item.paidAt,
    description: 'Paiement fournisseur ' + id,
    journalId,
    lines: [debit(account('401000'), item.amount), credit(account(treasury), item.amount)],
  };
}

async function supplierCredit(tx: Prisma.TransactionClient, id: string): Promise<SourcePosting> {
  const item = await tx.supplierReturnCredit.findUnique({ where: { id } });
  if (!item) throw new NotFoundException('Avoir fournisseur introuvable.');
  const { journalId, account } = await chart(tx, 'AC', ['401000', '408100', '445200']);
  return {
    date: item.recordedAt,
    description: 'Avoir fournisseur ' + item.reference,
    journalId,
    lines: [
      debit(account('401000'), item.amount.plus(item.taxAmount)),
      credit(account('408100'), item.amount),
      ...(item.taxAmount.gt(0) ? [credit(account('445200'), item.taxAmount)] : []),
    ],
  };
}

async function vatPayment(tx: Prisma.TransactionClient, id: string): Promise<SourcePosting> {
  const item = await tx.vatPayment.findUnique({ where: { id } });
  if (!item) throw new NotFoundException('Versement de TVA introuvable.');
  const treasury = paymentAccountCode(item.method, 'expense');
  const { journalId, account } = await chart(tx, treasuryJournal(item.method), ['444100', treasury]);
  return {
    date: item.paidAt,
    description: 'Versement de TVA ' + id,
    journalId,
    lines: [debit(account('444100'), item.amount), credit(account(treasury), item.amount)],
  };
}

export function buildPurchaseOrPaymentPosting(
  tx: Prisma.TransactionClient,
  type: PurchaseSource,
  id: string,
): Promise<SourcePosting> {
  switch (type) {
    case 'SUPPLIER_INVOICE':
      return supplierInvoice(tx, id);
    case 'SUPPLIER_PAYMENT':
      return supplierPayment(tx, id);
    case 'SUPPLIER_CREDIT':
      return supplierCredit(tx, id);
    case 'VAT_PAYMENT':
      return vatPayment(tx, id);
  }
}
