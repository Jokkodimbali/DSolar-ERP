import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { nextDocumentNumber } from './document-numbering';
import {
  accessibleActiveStoreIds,
  assertActiveStoreAccess,
} from '../../../infrastructure/prisma/store-access';
import { inEntryOrder } from '../domain/line-order';
import { allocateCredit, CreditAllocation } from '../domain/credit-tax';
import { CreditNotesRepository } from '../application/credit-notes.port';

@Injectable()
export class PrismaCreditNotesRepository implements CreditNotesRepository {
  constructor(private readonly prisma: PrismaService) {}

  list(invoiceId: string, actorId: string) {
    return this.prisma.$transaction(
      async (tx) => {
        const storeIds = await accessibleActiveStoreIds(tx, actorId);
        if (!storeIds.length) return [];
        return tx.creditNote.findMany({
          where: {
            invoiceId,
            invoice: { order: { lines: { some: {}, every: { storeId: { in: storeIds } } } } },
          },
          include: { lines: { orderBy: { id: 'asc' } } },
          orderBy: { issuedAt: 'desc' },
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  private async context(tx: Prisma.TransactionClient, invoiceId: string, actorId: string) {
    const invoice = await tx.invoice.findUnique({
      where: { id: invoiceId },
      include: {
        creditNotes: { include: { lines: { orderBy: { id: 'asc' } } } },
        lines: { orderBy: { id: 'asc' } },
        allocations: true,
        order: { include: { lines: { orderBy: { id: 'asc' } } } },
      },
    });
    if (!invoice) throw new NotFoundException('Facture introuvable.');
    if (!invoice.order) throw new ForbiddenException('Accès magasin refusé.');
    const stores = [...new Set(invoice.order.lines.map((line) => line.storeId))];
    await assertActiveStoreAccess(tx, actorId, stores, 'Accès magasin refusé.');
    if (invoice.status !== 'ISSUED') {
      throw new ConflictException('Seule une facture émise peut faire l’objet d’un avoir.');
    }
    const credited = invoice.creditNotes.reduce((sum, note) => sum.plus(note.amount), new Prisma.Decimal(0));
    const allocated = invoice.allocations.reduce(
      (sum, allocation) => sum.plus(allocation.amount),
      new Prisma.Decimal(0),
    );
    const available = invoice.totalTtc
      .minus(credited)
      .minus(Prisma.Decimal.max(allocated, invoice.order.amountPaid));

    return { invoice, order: invoice.order, stores, available };
  }

  private calculate(
    invoice: Awaited<ReturnType<PrismaCreditNotesRepository['context']>>['invoice'],
    lines: CreditAllocation[],
    amount?: string,
  ) {
    if (invoice.creditNotes.some((note) => !note.lines.length))
      throw new ConflictException('Avoir historique sans détail : régularisation préalable requise.');
    try {
      return allocateCredit(
        invoice.lines.map((line) => {
          const prior = invoice.creditNotes
            .flatMap((note) => note.lines)
            .filter((item) => item.invoiceLineId === line.id);
          return {
            id: line.id,
            total: line.lineTotal.toFixed(2),
            tax: line.taxAmount.toFixed(2),
            priorNet: prior.reduce((sum, item) => sum.plus(item.netAmount), new Prisma.Decimal(0)).toFixed(2),
            priorTax: prior.reduce((sum, item) => sum.plus(item.taxAmount), new Prisma.Decimal(0)).toFixed(2),
          };
        }),
        lines,
        amount,
      );
    } catch (error) {
      throw new ConflictException(error instanceof Error ? error.message : 'Ventilation invalide.');
    }
  }

  preview(invoiceId: string, actorId: string, lines: CreditAllocation[]) {
    return this.prisma.$transaction(
      async (tx) => {
        const { invoice, available } = await this.context(tx, invoiceId, actorId);
        const detail = this.calculate(invoice, lines);
        const amount = new Prisma.Decimal(detail.netAmount).plus(detail.taxAmount);
        if (amount.greaterThan(available))
          throw new ConflictException('Avoir supérieur au solde non encaissé de la facture.');
        return { invoiceId, amount: amount.toFixed(2), available: available.toFixed(2), ...detail };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  async issue(
    invoiceId: string,
    actorId: string,
    amountText: string,
    reason: string,
    lines?: CreditAllocation[],
    operationKey?: string,
  ) {
    if (!/^(?:0|[1-9]\d{0,15})(?:\.\d{1,2})?$/.test(amountText))
      throw new ConflictException('Montant de l’avoir invalide.');
    const amount = new Prisma.Decimal(amountText);
    const normalizedReason = reason.trim();
    if (!amount.isFinite() || !amount.greaterThan(0) || amount.decimalPlaces() > 2) {
      throw new ConflictException('Montant de l’avoir invalide.');
    }
    if (normalizedReason.length < 10 || normalizedReason.length > 500) {
      throw new ConflictException('Un motif détaillé est obligatoire.');
    }
    return this.prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT o.id FROM "SalesOrder" o JOIN "Invoice" i ON i."orderId" = o.id WHERE i.id = ${invoiceId}::uuid FOR UPDATE OF o`;
        await tx.$queryRaw`SELECT id FROM "Invoice" WHERE id = ${invoiceId}::uuid FOR UPDATE`;
        const { invoice, order, stores, available } = await this.context(tx, invoiceId, actorId);
        if (operationKey) {
          const existing = await tx.creditNote.findUnique({
            where: { operationKey },
            include: { lines: { orderBy: { id: 'asc' } } },
          });
          if (existing) {
            if (
              existing.invoiceId !== invoiceId ||
              !existing.amount.eq(amount) ||
              existing.reason !== normalizedReason ||
              existing.lines.length !== (lines?.length ?? 0) ||
              (lines &&
                (new Set(lines.map((line) => line.invoiceLineId)).size !== lines.length ||
                  !lines.every((line) =>
                    existing.lines.some(
                      (saved) =>
                        saved.invoiceLineId === line.invoiceLineId && saved.netAmount.eq(line.netAmount),
                    ),
                  )))
            )
              throw new ConflictException('Clé d’avoir déjà utilisée avec des données différentes.');
            return existing;
          }
        }
        if (amount.greaterThan(available)) {
          throw new ConflictException(
            'Avoir supérieur au solde non encaissé de la facture. Régularisez les règlements avant de créer cet avoir.',
          );
        }
        let detail: ReturnType<typeof allocateCredit> | undefined;
        if (lines) {
          detail = this.calculate(invoice, lines, amount.toFixed(2));
        } else if (
          invoice.creditNotes.some((note) => note.lines.length) ||
          (invoice.totalTax.gt(0) && !amount.eq(invoice.totalTtc))
        ) {
          throw new ConflictException('Ventilation par ligne obligatoire pour un avoir partiel taxable.');
        }
        const creditNote = await tx.creditNote.create({
          data: {
            number: await nextDocumentNumber(tx, 'AV'),
            operationKey,
            invoiceId,
            amount,
            reason: normalizedReason,
            issuedAt: new Date(),
            ...(detail
              ? {
                  netAmount: detail.netAmount,
                  taxAmount: detail.taxAmount,
                  lines: { create: inEntryOrder(detail.lines) },
                }
              : {}),
          },
          include: { lines: { orderBy: { id: 'asc' } } },
        });
        // Publish a new order row version to serialize concurrent payments and credits.
        await tx.salesOrder.update({
          where: { id: order.id },
          data: { amountPaid: order.amountPaid },
        });
        await tx.auditLog.create({
          data: {
            actorId,
            action: 'CREDIT_NOTE_ISSUED',
            entityType: 'CreditNote',
            entityId: creditNote.id,
            ...(stores.length === 1 ? { storeId: stores[0] } : {}),
            payload: { invoiceId, storeIds: stores, amount: amount.toString(), reason: normalizedReason },
          },
        });
        return creditNote;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }
}
