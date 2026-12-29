import { ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PostingLine } from '../domain/ledger-policy';
import { SourceType } from '../domain/source-types';
import { buildPurchaseOrPaymentPosting, withDeductibleVat } from './purchase-posting';
import type { SourcePosting } from './posting-support';
import { buildVatSettlementPosting } from './vat-settlement';
import { INSTALLATION_PRODUCT_ID } from '../../sales/domain/installation';

type Original = Prisma.LedgerEntryGetPayload<{ include: { lines: true; reversal: true } }>;

async function original(tx: Prisma.TransactionClient, type: SourceType, id: string): Promise<Original> {
  const entry = await tx.ledgerEntry.findUnique({
    where: { sourceType_sourceId: { sourceType: type, sourceId: id } },
    include: { lines: true, reversal: true },
  });
  if (!entry?.postedAt || entry.reversal)
    throw new ConflictException('Comptabiliser d’abord la pièce d’origine non contrepassée.');
  return entry;
}

function reverse(entry: Original, date: Date, description: string): SourcePosting {
  return {
    date,
    description,
    journalId: entry.journalId,
    reversalOfId: entry.id,
    lines: entry.lines.map((line) => ({
      accountId: line.accountId,
      debit: line.credit.toFixed(2),
      credit: line.debit.toFixed(2),
    })),
  };
}

async function fromRule(
  tx: Prisma.TransactionClient,
  key: string,
  date: Date,
  description: string,
  amount: Prisma.Decimal,
  tax = new Prisma.Decimal(0),
): Promise<SourcePosting> {
  if (amount.lte(0) || tax.lt(0) || tax.gt(amount))
    throw new ConflictException('Montant de la pièce invalide.');
  const rule = await tx.ledgerPostingRule.findUnique({ where: { key } });
  if (!rule) throw new ConflictException('Règle comptable manquante : ' + key);
  if (tax.gt(0) && !rule.taxAccountId) throw new ConflictException('Compte de taxe obligatoire.');
  const lines: PostingLine[] = [{ accountId: rule.debitAccountId, debit: amount.toFixed(2), credit: '0' }];
  if (amount.gt(tax))
    lines.push({ accountId: rule.creditAccountId, debit: '0', credit: amount.minus(tax).toFixed(2) });
  if (tax.gt(0) && rule.taxAccountId)
    lines.push({ accountId: rule.taxAccountId, debit: '0', credit: tax.toFixed(2) });
  return { date, description, journalId: rule.journalId, lines };
}

/** Compte de l'installation (services vendus), séparé des ventes de marchandises. */
async function servicesAccountId(tx: Prisma.TransactionClient): Promise<string | undefined> {
  const account = await tx.ledgerAccount.findUnique({ where: { code: '706000' }, select: { id: true } });
  return account?.id;
}

export async function buildSourcePosting(
  tx: Prisma.TransactionClient,
  type: SourceType,
  id: string,
): Promise<SourcePosting> {
  switch (type) {
    case 'INVOICE': {
      const item = await tx.invoice.findUnique({ where: { id } });
      if (!item) throw new NotFoundException('Facture introuvable.');
      if (item.status !== 'ISSUED' || !item.issuedAt || !item.totalHt.plus(item.totalTax).eq(item.totalTtc))
        throw new ConflictException('Facture émise et totaux cohérents requis.');
      const posting = await fromRule(
        tx,
        type,
        item.issuedAt,
        'Facture ' + item.number,
        item.totalTtc,
        item.totalTax,
      );
      const installation = await tx.invoiceLine.aggregate({
        where: { invoiceId: id, productId: INSTALLATION_PRODUCT_ID },
        _sum: { lineTotal: true, taxAmount: true },
      });
      const services = new Prisma.Decimal(installation._sum.lineTotal ?? 0).minus(
        installation._sum.taxAmount ?? 0,
      );
      if (services.lte(0)) return posting;
      const accountId = await servicesAccountId(tx);
      if (!accountId) throw new ConflictException('Compte 706000 (services vendus) manquant.');
      const [receivable, revenue, ...taxes] = posting.lines;
      const goods = new Prisma.Decimal(revenue.credit).minus(services);
      return {
        ...posting,
        lines: [
          receivable,
          ...(goods.gt(0) ? [{ ...revenue, credit: goods.toFixed(2) }] : []),
          { accountId, debit: '0', credit: services.toFixed(2) },
          ...taxes,
        ],
      };
    }
    case 'CREDIT_NOTE': {
      const item = await tx.creditNote.findUnique({ where: { id }, include: { invoice: true } });
      if (!item) throw new NotFoundException('Avoir client introuvable.');
      if (!item.issuedAt || item.amount.lte(0) || item.invoice.status !== 'ISSUED')
        throw new ConflictException('Avoir émis sur facture valide requis.');
      const entry = await original(tx, 'INVOICE', item.invoiceId);
      const debit = entry.lines.filter((line) => line.debit.gt(0));
      const credits = entry.lines.filter((line) => line.credit.gt(0));
      if (debit.length !== 1 || !credits.length || !debit[0].debit.eq(item.invoice.totalTtc))
        throw new ConflictException('Imputation initiale incompatible.');
      const related = await tx.creditNote.findMany({
        where: { invoiceId: item.invoiceId },
        select: { id: true },
      });
      const prior = await tx.ledgerLine.aggregate({
        where: {
          entry: {
            sourceType: 'CREDIT_NOTE',
            sourceId: { in: related.map((row) => row.id) },
            postedAt: { not: null },
          },
        },
        _sum: { debit: true },
      });
      const already = prior._sum.debit ?? new Prisma.Decimal(0);
      if (already.plus(item.amount).gt(debit[0].debit))
        throw new ConflictException('Avoirs cumulés supérieurs à la facture.');
      let lines: PostingLine[];
      if (item.netAmount !== null && item.taxAmount !== null) {
        if (!item.netAmount.plus(item.taxAmount).eq(item.amount))
          throw new ConflictException('Ventilation de l’avoir incohérente.');
        const servicesId = await servicesAccountId(tx);
        const services = credits.find((line) => line.accountId === servicesId);
        let serviceNet = new Prisma.Decimal(0);
        if (services) {
          const installation = await tx.creditNoteLine.aggregate({
            where: { creditNoteId: item.id, invoiceLine: { productId: INSTALLATION_PRODUCT_ID } },
            _sum: { netAmount: true },
          });
          serviceNet = new Prisma.Decimal(installation._sum.netAmount ?? 0);
        }
        const goodsNet = item.netAmount.minus(serviceNet);
        const goodsHt = item.invoice.totalHt.minus(services?.credit ?? 0);
        const candidates = credits.filter((line) => line !== services && line.credit.eq(goodsHt));
        let revenue = candidates.length === 1 ? candidates[0] : undefined;
        if (!revenue && candidates.length > 1) {
          const classified = await tx.ledgerAccountClassification.findMany({
            where: { accountId: { in: candidates.map((line) => line.accountId) }, category: 'REVENUE' },
          });
          if (classified.length === 1)
            revenue = candidates.find((line) => line.accountId === classified[0].accountId);
        }
        const tax = credits.find(
          (line) =>
            line !== services &&
            line.accountId !== revenue?.accountId &&
            line.credit.eq(item.invoice.totalTax),
        );
        if ((goodsNet.gt(0) && !revenue) || (item.taxAmount.gt(0) && !tax))
          throw new ConflictException('Imputation fiscale historique ambiguë.');
        lines = [];
        if (goodsNet.gt(0) && revenue)
          lines.push({ accountId: revenue.accountId, debit: goodsNet.toFixed(2), credit: '0' });
        if (serviceNet.gt(0) && services)
          lines.push({ accountId: services.accountId, debit: serviceNet.toFixed(2), credit: '0' });
        if (item.taxAmount.gt(0) && tax)
          lines.push({ accountId: tax.accountId, debit: item.taxAmount.toFixed(2), credit: '0' });
        for (const line of lines) {
          const originalCredit = credits.find((credit) => credit.accountId === line.accountId);
          const previous = await tx.ledgerLine.aggregate({
            where: {
              accountId: line.accountId,
              entry: {
                sourceType: 'CREDIT_NOTE',
                sourceId: { in: related.map((row) => row.id) },
                postedAt: { not: null },
              },
            },
            _sum: { debit: true },
          });
          if (
            !originalCredit ||
            (previous._sum.debit ?? new Prisma.Decimal(0)).plus(line.debit).gt(originalCredit.credit)
          )
            throw new ConflictException('Avoir fiscal cumulé supérieur au montant original.');
        }
      } else {
        if (item.invoice.totalTax.gt(0) && !item.amount.eq(item.invoice.totalTtc))
          throw new ConflictException('Ventilation fiscale détaillée requise pour un avoir partiel taxable.');
        lines = item.amount.eq(item.invoice.totalTtc)
          ? credits.map((line) => ({ accountId: line.accountId, debit: line.credit.toFixed(2), credit: '0' }))
          : credits.length === 1
            ? [{ accountId: credits[0].accountId, debit: item.amount.toFixed(2), credit: '0' }]
            : [];
      }
      if (!lines.length) throw new ConflictException('Ventilation de l’avoir requise.');
      lines.push({ accountId: debit[0].accountId, debit: '0', credit: item.amount.toFixed(2) });
      return {
        date: item.issuedAt,
        journalId: entry.journalId,
        description: 'Avoir client ' + item.number,
        lines,
      };
    }
    case 'CASH_TRANSFER': {
      const movements = await tx.cashMovement.findMany({
        where: { transferKey: id },
        include: { session: true },
      });
      const outgoing = movements.find((movement) => movement.amount.lt(0));
      const incoming = movements.find((movement) => movement.amount.gt(0));
      if (
        movements.length !== 2 ||
        !outgoing ||
        !incoming ||
        !outgoing.amount.negated().eq(incoming.amount) ||
        outgoing.session.registerId === incoming.session.registerId ||
        outgoing.createdAt.toISOString().slice(0, 10) !== incoming.createdAt.toISOString().slice(0, 10)
      )
        throw new ConflictException('Transfert intercaisses incohérent ou introuvable.');
      const cashAccount = await tx.ledgerAccount.findUnique({ where: { code: '571000' } });
      const journal = await tx.ledgerJournal.findUnique({ where: { code: 'CA' } });
      if (!cashAccount || !journal)
        throw new ConflictException('Référentiel comptable automatique indisponible.');
      // Both registers belong to the same general-ledger cash account. The movement is
      // recorded in the cash journal and balances without a register-specific rule.
      return {
        date: outgoing.createdAt,
        description: 'Transfert intercaisses ' + id,
        journalId: journal.id,
        lines: [
          { accountId: cashAccount.id, debit: incoming.amount.toFixed(2), credit: '0' },
          { accountId: cashAccount.id, debit: '0', credit: incoming.amount.toFixed(2) },
        ],
      };
    }
    case 'PAYMENT': {
      const item = await tx.payment.findUnique({ where: { id } });
      if (!item) throw new NotFoundException('Paiement introuvable.');
      return fromRule(tx, type + ':' + item.method, item.receivedAt, 'Encaissement ' + id, item.amount);
    }
    case 'PAYMENT_REVERSAL': {
      const item = await tx.paymentReversal.findUnique({ where: { id } });
      if (!item) throw new NotFoundException('Contrepassation introuvable.');
      const entry = await original(tx, 'PAYMENT', item.paymentId);
      const debit = entry.lines.reduce((sum, line) => sum.plus(line.debit), new Prisma.Decimal(0));
      if (!debit.eq(item.amount))
        throw new ConflictException('Contrepassation partielle non prise en charge.');
      return reverse(entry, item.createdAt, 'Remboursement client ' + id);
    }
    case 'CUSTOMER_REFUND': {
      const item = await tx.customerRefund.findUnique({ where: { id } });
      if (!item) throw new NotFoundException('Remboursement client introuvable.');
      // L’inverse d’un encaissement du même mode : le client n’est plus créancier, la trésorerie sort.
      const rule = await fromRule(tx, 'PAYMENT:' + item.method, item.createdAt, '', item.amount);
      return {
        ...rule,
        description: 'Remboursement de retour client ' + id,
        lines: rule.lines.map((line) => ({ ...line, debit: line.credit, credit: line.debit })),
      };
    }
    case 'EXPENSE': {
      const item = await tx.expense.findUnique({ where: { id } });
      if (!item) throw new NotFoundException('Dépense introuvable.');
      if (!item.paidAt || !item.method || !['PAID', 'REFUNDED'].includes(item.status))
        throw new ConflictException('Dépense payée obligatoire.');
      const posting = await fromRule(
        tx,
        type + ':' + item.method + ':' + item.categoryId,
        item.paidAt,
        'Dépense ' + id,
        item.amount,
      );
      return item.taxAmount?.gt(0) ? withDeductibleVat(tx, posting, item.amount, item.taxAmount) : posting;
    }
    case 'EXPENSE_REFUND': {
      const item = await tx.expense.findUnique({ where: { id } });
      if (!item) throw new NotFoundException('Dépense introuvable.');
      if (item.status !== 'REFUNDED' || !item.endedAt) throw new ConflictException('Dépense non remboursée.');
      return reverse(await original(tx, 'EXPENSE', id), item.endedAt, 'Remboursement de dépense ' + id);
    }
    case 'GOODS_RECEIPT': {
      const item = await tx.goodsReceipt.findUnique({ where: { id }, include: { lines: true } });
      if (!item) throw new NotFoundException('Réception introuvable.');
      if (item.status !== 'CONFIRMED' || !item.receivedAt)
        throw new ConflictException('Réception confirmée obligatoire.');
      const amount = item.lines.reduce(
        (sum, line) =>
          sum.plus(line.quantity.mul(line.unitCost).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP)),
        new Prisma.Decimal(0),
      );
      return fromRule(tx, type, item.receivedAt, 'Réception ' + item.number, amount);
    }
    case 'SUPPLIER_RETURN': {
      const item = await tx.supplierReturn.findUnique({ where: { id } });
      if (!item) throw new NotFoundException('Retour introuvable.');
      if (item.status !== 'CONFIRMED' || !item.confirmedAt || item.total.lte(0))
        throw new ConflictException('Retour confirmé valorisé obligatoire.');
      const entry = await original(tx, 'GOODS_RECEIPT', item.receiptId);
      const debit = entry.lines.find((line) => line.debit.gt(0));
      const credit = entry.lines.find((line) => line.credit.gt(0));
      if (entry.lines.length !== 2 || !debit || !credit)
        throw new ConflictException('Imputation de la réception non compatible.');
      const related = await tx.supplierReturn.findMany({
        where: { receiptId: item.receiptId },
        select: { id: true },
      });
      const prior = await tx.ledgerLine.aggregate({
        where: {
          entry: {
            sourceType: 'SUPPLIER_RETURN',
            sourceId: { in: related.map((row) => row.id) },
            postedAt: { not: null },
          },
        },
        _sum: { debit: true },
      });
      if ((prior._sum.debit ?? new Prisma.Decimal(0)).plus(item.total).gt(debit.debit))
        throw new ConflictException('Valorisation cumulée supérieure à la réception.');
      return {
        date: item.confirmedAt,
        description: 'Retour fournisseur ' + id,
        journalId: entry.journalId,
        lines: [
          { accountId: credit.accountId, debit: item.total.toFixed(2), credit: '0' },
          { accountId: debit.accountId, debit: '0', credit: item.total.toFixed(2) },
        ],
      };
    }
    case 'CASH_MOVEMENT': {
      const item = await tx.cashMovement.findUnique({
        where: { id },
        include: {
          expensePayment: true,
          expenseRefund: true,
          supplierPayment: true,
          supplierPaymentReversal: true,
          customerRefund: true,
          reversalOf: { include: { expensePayment: true, supplierPayment: true } },
        },
      });
      if (!item) throw new NotFoundException('Mouvement de caisse introuvable.');
      if (
        item.transferKey ||
        item.paymentId ||
        item.customerRefund ||
        item.expensePayment ||
        item.expenseRefund ||
        item.reversalOf?.paymentId ||
        item.reversalOf?.expensePayment ||
        item.supplierPayment ||
        item.supplierPaymentReversal ||
        item.reversalOf?.supplierPayment
      )
        throw new ConflictException(
          'Comptabiliser la pièce commerciale liée ; transfert à traiter séparément.',
        );
      if (item.reversalOfId)
        return reverse(
          await original(tx, type, item.reversalOfId),
          item.createdAt,
          'Correction caisse ' + id,
        );
      return fromRule(
        tx,
        item.amount.gt(0) ? 'CASH_IN' : 'CASH_OUT',
        item.createdAt,
        'Mouvement caisse ' + id,
        item.amount.abs(),
      );
    }
    case 'CASH_VARIANCE': {
      const session = await tx.cashSession.findUnique({ where: { id } });
      if (!session || !session.closedAt || session.counted === null || session.expected === null)
        throw new ConflictException('Écart de caisse clôturé et compté obligatoire.');
      const difference = session.counted.minus(session.expected);
      if (difference.isZero())
        throw new ConflictException('La session ne présente aucun écart à comptabiliser.');
      const [cash, shortage, surplus, journal] = await Promise.all([
        tx.ledgerAccount.findUnique({ where: { code: '571000' } }),
        tx.ledgerAccount.findUnique({ where: { code: '658800' } }),
        tx.ledgerAccount.findUnique({ where: { code: '758800' } }),
        tx.ledgerJournal.findUnique({ where: { code: 'CA' } }),
      ]);
      if (!cash || !shortage || !surplus || !journal)
        throw new ConflictException('Référentiel de comptabilisation des écarts de caisse indisponible.');
      const amount = difference.abs().toFixed(2);
      return {
        date: session.closedAt,
        description: `Écart de caisse ${difference.gt(0) ? 'excédentaire' : 'déficitaire'} ${id}`,
        journalId: journal.id,
        lines: difference.gt(0)
          ? [
              { accountId: cash.id, debit: amount, credit: '0' },
              { accountId: surplus.id, debit: '0', credit: amount },
            ]
          : [
              { accountId: shortage.id, debit: amount, credit: '0' },
              { accountId: cash.id, debit: '0', credit: amount },
            ],
      };
    }
    case 'CASH_SESSION_OPENING': {
      const session = await tx.cashSession.findUnique({ where: { id }, include: { register: true } });
      if (!session) throw new NotFoundException('Session de caisse introuvable.');
      const previous = await tx.cashSession.findFirst({
        where: {
          registerId: session.registerId,
          id: { not: id },
          closedAt: { not: null },
          openedAt: { lt: session.openedAt },
        },
        orderBy: [{ closedAt: 'desc' }, { openedAt: 'desc' }],
        select: { counted: true },
      });
      if (previous && previous.counted === null)
        throw new ConflictException(
          'Le comptage de la session précédente manque pour reprendre le fond initial.',
        );
      const difference = session.opening.minus(previous?.counted ?? 0);
      if (difference.isZero())
        throw new ConflictException('Le fond initial ne présente aucune variation à comptabiliser.');
      const [cash, suspense, journal] = await Promise.all([
        tx.ledgerAccount.findUnique({ where: { code: '571000' } }),
        tx.ledgerAccount.findUnique({ where: { code: '471000' } }),
        tx.ledgerJournal.findUnique({ where: { code: 'CA' } }),
      ]);
      if (!cash || !suspense || !journal)
        throw new ConflictException('Référentiel du fond initial de caisse indisponible.');
      const amount = difference.abs().toFixed(2);
      return {
        date: session.openedAt,
        description: `Variation du fond initial de caisse — ${session.register.name}`,
        journalId: journal.id,
        lines: difference.gt(0)
          ? [
              { accountId: cash.id, debit: amount, credit: '0' },
              { accountId: suspense.id, debit: '0', credit: amount },
            ]
          : [
              { accountId: suspense.id, debit: amount, credit: '0' },
              { accountId: cash.id, debit: '0', credit: amount },
            ],
      };
    }
    case 'SUPPLIER_INVOICE':
    case 'SUPPLIER_PAYMENT':
    case 'SUPPLIER_CREDIT':
    case 'VAT_PAYMENT':
      return buildPurchaseOrPaymentPosting(tx, type, id);
    case 'SUPPLIER_PAYMENT_REVERSAL': {
      const item = await tx.supplierPayment.findUnique({ where: { id } });
      if (!item?.reversedAt) throw new ConflictException('Paiement fournisseur non annulé.');
      return reverse(
        await original(tx, 'SUPPLIER_PAYMENT', id),
        item.reversedAt,
        'Annulation de paiement fournisseur ' + id,
      );
    }
    case 'VAT_SETTLEMENT':
      return buildVatSettlementPosting(tx, id);
    case 'STOCK_PERIODIC_VALUATION':
    case 'STOCK_OPENING_VALUATION':
      throw new ConflictException('Cette valorisation est traitée par le service comptable spécialisé.');
  }
}
