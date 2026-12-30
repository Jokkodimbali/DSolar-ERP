import { retryWriteConflict } from '../../../infrastructure/prisma/retry-write-conflict';
import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { pageBounds, pageResult } from '../../../shared/pagination';
import {
  ExpenseCriteria,
  ExpensePayment,
  ExpenseProofCreateInput,
  ExpenseProofFile,
  ExpenseProofMetadata,
  ExpensesPort,
  NewExpense,
} from '../application/expenses.port';
import { validCashAmount } from '../../treasury/domain/cash-amount';
import { recordDrawerMovement } from '../../treasury/infrastructure/cash-drawer-movement';
import { conflictMessage } from '../../../shared/unique-conflict';

const expenseProofMetadata = {
  id: true,
  expenseId: true,
  fileName: true,
  mimeType: true,
  sizeBytes: true,
  uploadedAt: true,
} satisfies Prisma.ExpenseProofSelect;

type ExpenseProofMetadataRow = Prisma.ExpenseProofGetPayload<{ select: typeof expenseProofMetadata }>;

@Injectable()
export class ExpensesRepository implements ExpensesPort {
  constructor(private readonly prisma: PrismaService) {}

  private async transaction<T>(actor: string, work: (tx: Prisma.TransactionClient) => Promise<T>) {
    try {
      return await retryWriteConflict(() =>
        this.prisma.$transaction(
          async (tx) => {
            const user = await tx.user.findFirst({
              where: { id: actor, status: 'ACTIVE', roles: { some: { role: { code: 'ADMIN' } } } },
            });
            if (!user) throw new ForbiddenException('Accès dépenses interdit.');
            return work(tx);
          },
          { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
        ),
      );
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && ['P2002', 'P2034'].includes(error.code))
        throw new ConflictException(conflictMessage(error));
      throw error;
    }
  }

  private async audit(
    tx: Prisma.TransactionClient,
    actorId: string,
    action: string,
    entityId: string,
    storeId?: string,
  ) {
    await tx.auditLog.create({ data: { actorId, action, entityId, storeId, entityType: 'Expense' } });
  }

  private proofMetadata(row: ExpenseProofMetadataRow): ExpenseProofMetadata {
    return { ...row, mimeType: row.mimeType as ExpenseProofMetadata['mimeType'] };
  }

  categories(actor: string) {
    return this.transaction(actor, (tx) => tx.expenseCategory.findMany({ orderBy: { name: 'asc' } }));
  }

  createCategory(name: string, actor: string) {
    return this.transaction(actor, async (tx) => {
      const category = await tx.expenseCategory.create({ data: { name } });
      await this.audit(tx, actor, 'EXPENSE_CATEGORY_CREATED', category.id);
      return category;
    });
  }

  renameCategory(id: string, name: string, actor: string) {
    return this.transaction(actor, async (tx) => {
      const current = await tx.expenseCategory.findUnique({ where: { id } });
      if (!current) throw new NotFoundException('Catégorie de dépense introuvable.');
      const category = await tx.expenseCategory.update({ where: { id }, data: { name } });
      await this.audit(tx, actor, 'EXPENSE_CATEGORY_UPDATED', category.id);
      return category;
    });
  }

  list(actor: string, storeId?: string) {
    return this.transaction(actor, (tx) =>
      tx.expense.findMany({
        where: { storeId },
        include: { category: true },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 200,
      }),
    );
  }

  search(actor: string, query: ExpenseCriteria) {
    const { page, limit, skip } = pageBounds(query);
    const search = query.search?.trim();
    const contains = search ? { contains: search, mode: 'insensitive' as const } : undefined;
    const where: Prisma.ExpenseWhereInput = {
      storeId: query.storeId,
      status: query.status,
      ...(contains
        ? {
            OR: [
              { description: contains },
              { reference: contains },
              { category: { name: contains } },
              { store: { name: contains } },
            ],
          }
        : {}),
    };
    return this.transaction(actor, async (tx) => {
      const [items, total] = await Promise.all([
        tx.expense.findMany({
          where,
          include: { category: true },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          skip,
          take: limit,
        }),
        tx.expense.count({ where }),
      ]);
      return pageResult(items, total, page, limit);
    });
  }

  private async attachProof(
    tx: Prisma.TransactionClient,
    expenseId: string,
    storeId: string,
    actor: string,
    proof: ExpenseProofCreateInput,
  ): Promise<void> {
    const existing = await tx.expenseProof.findUnique({
      where: { expenseId_sha256: { expenseId, sha256: proof.sha256 } },
      select: { id: true },
    });
    if (existing) return;
    const row = await tx.expenseProof.create({
      data: {
        expenseId,
        uploadedBy: actor,
        fileName: proof.fileName,
        mimeType: proof.mimeType,
        sizeBytes: proof.sizeBytes,
        sha256: proof.sha256,
        data: new Uint8Array(proof.data),
      },
      select: expenseProofMetadata,
    });
    await tx.auditLog.create({
      data: {
        actorId: actor,
        storeId,
        action: 'EXPENSE_PROOF_UPLOADED',
        entityType: 'Expense',
        entityId: expenseId,
        payload: { proofId: row.id, fileName: row.fileName, sizeBytes: row.sizeBytes },
      },
    });
  }

  create(input: NewExpense, actor: string, proof?: ExpenseProofCreateInput) {
    return this.transaction(actor, async (tx) => {
      if (!validCashAmount(input.amount, false, false))
        throw new ConflictException('Montant de dépense invalide.');
      const existing = await tx.expense.findUnique({ where: { operationKey: input.operationKey } });
      if (existing) {
        if (
          existing.createdBy !== actor ||
          existing.storeId !== input.storeId ||
          existing.categoryId !== input.categoryId ||
          existing.description !== input.description ||
          !existing.amount.eq(input.amount) ||
          !existing.taxAmount.eq(input.taxAmount ?? 0)
        )
          throw new ConflictException('Clé opération déjà utilisée.');
        if (proof) await this.attachProof(tx, existing.id, existing.storeId, actor, proof);
        return existing;
      }
      const store = await tx.store.findFirst({ where: { id: input.storeId, status: 'ACTIVE' } });
      const category = await tx.expenseCategory.findUnique({ where: { id: input.categoryId } });
      if (!store || !category) throw new NotFoundException('Magasin actif ou catégorie introuvable.');
      const expense = await tx.expense.create({ data: { ...input, createdBy: actor } });
      await this.audit(tx, actor, 'EXPENSE_CREATED', expense.id, expense.storeId);
      if (proof) await this.attachProof(tx, expense.id, expense.storeId, actor, proof);
      return expense;
    });
  }

  private async expense(tx: Prisma.TransactionClient, id: string) {
    const expense = await tx.expense.findUnique({ where: { id }, include: { cashMovement: true } });
    if (!expense) throw new NotFoundException('Dépense introuvable.');
    return expense;
  }

  approve(id: string, actor: string) {
    return this.transaction(actor, async (tx) => {
      const expense = await this.expense(tx, id);
      if (expense.status !== 'DRAFT') throw new ConflictException('Dépense non modifiable.');
      const result = await tx.expense.update({
        where: { id },
        data: { status: 'APPROVED', approvedAt: new Date(), approvedBy: actor },
      });
      await this.audit(tx, actor, 'EXPENSE_APPROVED', id, expense.storeId);
      return result;
    });
  }

  private async cash(
    tx: Prisma.TransactionClient,
    sessionId: string,
    storeId: string,
    amount: Prisma.Decimal,
    actor: string,
    reason: string,
    reversalOfId?: string,
  ) {
    const { movement } = await recordDrawerMovement(tx, {
      sessionId,
      storeId,
      amount,
      actorId: actor,
      reason,
      reversalOfId,
    });
    await tx.auditLog.create({
      data: {
        actorId: actor,
        storeId,
        action: reversalOfId ? 'CASH_EXPENSE_REFUNDED' : 'CASH_EXPENSE_PAID',
        entityType: 'Treasury',
        entityId: movement.id,
      },
    });
    return movement;
  }

  pay(id: string, input: ExpensePayment, actor: string) {
    return this.transaction(actor, async (tx) => {
      const expense = await this.expense(tx, id);
      if (expense.status !== 'APPROVED') throw new ConflictException('Dépense non approuvée.');
      if (input.method === 'CASH' ? !input.sessionId : !!input.sessionId || !input.reference)
        throw new ConflictException('Mode de paiement invalide.');
      const movement =
        input.method === 'CASH' && input.sessionId
          ? await this.cash(tx, input.sessionId, expense.storeId, expense.amount.negated(), actor, 'Dépense')
          : null;
      const result = await tx.expense.update({
        where: { id },
        data: {
          status: 'PAID',
          paidAt: new Date(),
          paidBy: actor,
          method: input.method,
          reference: input.reference,
          cashMovementId: movement?.id,
        },
      });
      await this.audit(tx, actor, 'EXPENSE_PAID', id, expense.storeId);
      return result;
    });
  }

  cancel(id: string, reason: string, actor: string) {
    return this.transaction(actor, async (tx) => {
      const expense = await this.expense(tx, id);
      if (!['DRAFT', 'APPROVED'].includes(expense.status))
        throw new ConflictException('Une dépense payée doit être remboursée.');
      const result = await tx.expense.update({
        where: { id },
        data: { status: 'CANCELLED', endedAt: new Date(), endedBy: actor, endReason: reason },
      });
      await this.audit(tx, actor, 'EXPENSE_CANCELLED', id, expense.storeId);
      return result;
    });
  }

  refund(id: string, reason: string, actor: string) {
    return this.transaction(actor, async (tx) => {
      const expense = await this.expense(tx, id);
      if (expense.status !== 'PAID') throw new ConflictException('Dépense non remboursable.');
      let refundMovementId: string | undefined;
      if (expense.method === 'CASH') {
        if (!expense.cashMovement) throw new ConflictException('Mouvement initial introuvable.');
        const original = await tx.cashSession.findUniqueOrThrow({
          where: { id: expense.cashMovement.sessionId },
        });
        const current = await tx.cashSession.findFirst({
          where: { registerId: original.registerId, closedAt: null },
        });
        if (!current) throw new ConflictException('Ouvrir la caisse d’origine pour le remboursement.');
        const refund = await this.cash(
          tx,
          current.id,
          expense.storeId,
          expense.amount,
          actor,
          'Remboursement de dépense',
          expense.cashMovement.id,
        );
        refundMovementId = refund.id;
      }
      const result = await tx.expense.update({
        where: { id },
        data: {
          status: 'REFUNDED',
          endedAt: new Date(),
          endedBy: actor,
          endReason: reason,
          refundMovementId,
        },
      });
      await this.audit(tx, actor, 'EXPENSE_REFUNDED', id, expense.storeId);
      return result;
    });
  }

  summary(actor: string, storeId?: string) {
    return this.transaction(actor, (tx) =>
      tx.expense.groupBy({
        by: ['status', 'categoryId'],
        where: { storeId },
        _sum: { amount: true },
        _count: true,
      }),
    );
  }

  proofs(expenseId: string, actor: string): Promise<ExpenseProofMetadata[]> {
    return this.transaction(actor, async (tx) => {
      const expense = await tx.expense.findUnique({ where: { id: expenseId }, select: { id: true } });
      if (!expense) throw new NotFoundException('Dépense introuvable.');
      const rows = await tx.expenseProof.findMany({
        where: { expenseId },
        select: expenseProofMetadata,
        orderBy: [{ uploadedAt: 'desc' }, { id: 'desc' }],
      });
      return rows.map((row) => this.proofMetadata(row));
    });
  }

  proofForDownload(expenseId: string, proofId: string, actor: string): Promise<ExpenseProofFile | null> {
    return this.transaction(actor, async (tx) => {
      const row = await tx.expenseProof.findFirst({
        where: { id: proofId, expenseId },
        include: { expense: { select: { storeId: true } } },
      });
      if (!row) return null;
      await tx.auditLog.create({
        data: {
          actorId: actor,
          storeId: row.expense.storeId,
          action: 'EXPENSE_PROOF_DOWNLOADED',
          entityType: 'Expense',
          entityId: expenseId,
          payload: { proofId: row.id, fileName: row.fileName, sizeBytes: row.sizeBytes },
        },
      });
      return {
        id: row.id,
        expenseId: row.expenseId,
        fileName: row.fileName,
        mimeType: row.mimeType as ExpenseProofFile['mimeType'],
        sizeBytes: row.sizeBytes,
        sha256: row.sha256,
        uploadedAt: row.uploadedAt,
        data: row.data,
      };
    });
  }
}
