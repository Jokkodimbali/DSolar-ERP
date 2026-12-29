import { retryWriteConflict } from '../../../infrastructure/prisma/retry-write-conflict';
import { randomUUID } from 'node:crypto';
import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { pageBounds, pageResult, type ListCriteria } from '../../../shared/pagination';
import { TreasuryPort } from '../application/treasury.port';
import { lockSession } from './cash-drawer-movement';
import { validCashAmount } from '../domain/cash-amount';
import { conflictMessage } from '../../../shared/unique-conflict';
import { francs } from '../../../shared/french-money';

/** Sous le verrou de la session, attendre une vente en cours plutôt qu’être rejeté par elle. */
const WAIT_FOR_SALES = Prisma.TransactionIsolationLevel.ReadCommitted;

@Injectable()
export class TreasuryRepository implements TreasuryPort {
  constructor(private readonly prisma: PrismaService) {}

  private async admin(tx: Prisma.TransactionClient, actor: string) {
    const user = await tx.user.findFirst({
      where: { id: actor, status: 'ACTIVE', roles: { some: { role: { code: 'ADMIN' } } } },
    });
    if (!user) throw new ForbiddenException('Accès trésorerie interdit.');
  }

  private async transaction<T>(
    actor: string,
    work: (tx: Prisma.TransactionClient) => Promise<T>,
    isolationLevel: Prisma.TransactionIsolationLevel = Prisma.TransactionIsolationLevel.Serializable,
  ) {
    try {
      return await retryWriteConflict(() =>
        this.prisma.$transaction(
          async (tx) => {
            await this.admin(tx, actor);
            return work(tx);
          },
          { isolationLevel },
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
    actor: string,
    storeId: string,
    action: string,
    id: string,
    payload?: Prisma.InputJsonValue,
  ) {
    await tx.auditLog.create({
      data: { actorId: actor, storeId, action, entityType: 'Treasury', entityId: id, payload },
    });
  }

  /** Dernier montant compté d’une caisse : le fond attendu à la prochaine ouverture. */
  private async lastCounted(tx: Prisma.TransactionClient, registerId: string) {
    const previous = await tx.cashSession.findFirst({
      where: { registerId, closedAt: { not: null }, counted: { not: null } },
      orderBy: [{ closedAt: 'desc' }, { openedAt: 'desc' }],
      select: { counted: true },
    });
    return previous?.counted ?? null;
  }

  list(actor: string) {
    return this.transaction(actor, async (tx) => {
      const registers = await tx.cashRegister.findMany({
        select: {
          id: true,
          storeId: true,
          name: true,
          sessions: {
            where: { closedAt: null },
            orderBy: { openedAt: 'desc' },
            take: 2,
            select: {
              id: true,
              registerId: true,
              opening: true,
              openedAt: true,
              closedAt: true,
              counted: true,
              expected: true,
            },
          },
        },
      });
      return Promise.all(
        registers.map(async (register) => ({
          ...register,
          lastCounted: (await this.lastCounted(tx, register.id))?.toFixed(2) ?? null,
        })),
      );
    });
  }

  sessions(register: string, actor: string, query: ListCriteria) {
    const { page, limit, skip } = pageBounds(query);
    return this.transaction(actor, async (tx) => {
      if (!(await tx.cashRegister.findUnique({ where: { id: register }, select: { id: true } })))
        throw new NotFoundException('Caisse introuvable.');
      const where = { registerId: register };
      const [items, total] = await Promise.all([
        tx.cashSession.findMany({
          where,
          orderBy: [{ openedAt: 'desc' }, { id: 'desc' }],
          skip,
          take: limit,
        }),
        tx.cashSession.count({ where }),
      ]);
      return pageResult(items, total, page, limit);
    });
  }

  movements(session: string, actor: string, query: ListCriteria) {
    const { page, limit, skip } = pageBounds(query);
    const search = query.search?.trim();
    return this.transaction(actor, async (tx) => {
      await this.session(tx, session, false);
      const where: Prisma.CashMovementWhereInput = {
        sessionId: session,
        ...(search ? { reason: { contains: search, mode: 'insensitive' } } : {}),
      };
      const [items, total] = await Promise.all([
        tx.cashMovement.findMany({
          where,
          include: {
            reversal: { select: { id: true } },
            expensePayment: { select: { id: true } },
            expenseRefund: { select: { id: true } },
            supplierPayment: { select: { id: true } },
            supplierPaymentReversal: { select: { id: true } },
          },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          skip,
          take: limit,
        }),
        tx.cashMovement.count({ where }),
      ]);
      return pageResult(items, total, page, limit);
    });
  }

  candidates(session: string, actor: string, query: ListCriteria) {
    const { page, limit, skip } = pageBounds(query);
    const search = query.search?.trim();
    return this.transaction(actor, async (tx) => {
      const current = await this.session(tx, session);
      const where: Prisma.PaymentWhereInput = {
        method: 'CASH',
        amount: { gt: 0 },
        reversals: { none: {} },
        cashMovement: null,
        order: {
          lines: { some: {}, every: { storeId: current.register.storeId } },
          ...(search ? { number: { contains: search, mode: 'insensitive' } } : {}),
        },
      };
      const [items, total] = await Promise.all([
        tx.payment.findMany({
          where,
          select: { id: true, amount: true, receivedAt: true, order: { select: { id: true, number: true } } },
          orderBy: [{ receivedAt: 'desc' }, { id: 'desc' }],
          skip,
          take: limit,
        }),
        tx.payment.count({ where }),
      ]);
      return pageResult(items, total, page, limit);
    });
  }

  create(store: string, name: string, actor: string) {
    return this.transaction(actor, async (tx) => {
      if (!(await tx.store.findFirst({ where: { id: store, status: 'ACTIVE' } })))
        throw new NotFoundException('Magasin actif introuvable.');
      const result = await tx.cashRegister.create({ data: { storeId: store, name } });
      await this.audit(tx, actor, store, 'CASH_REGISTER_CREATED', result.id);
      return result;
    });
  }

  rename(register: string, name: string, actor: string) {
    return this.transaction(actor, async (tx) => {
      const current = await tx.cashRegister.findUnique({ where: { id: register } });
      if (!current) throw new NotFoundException('Caisse introuvable.');
      const result = await tx.cashRegister.update({ where: { id: register }, data: { name } });
      await this.audit(tx, actor, current.storeId, 'CASH_REGISTER_UPDATED', result.id);
      return result;
    });
  }

  open(register: string, amount: string, actor: string, reason?: string) {
    return this.transaction(actor, async (tx) => {
      if (!validCashAmount(amount)) throw new ConflictException('Montant d’ouverture invalide.');
      const cash = await tx.cashRegister.findFirst({
        where: { id: register, store: { status: 'ACTIVE' } },
      });
      if (!cash) throw new NotFoundException('Caisse introuvable.');
      const previous = await this.lastCounted(tx, register);
      const motive = reason?.trim() ?? '';
      const differs = previous !== null && !previous.equals(amount);
      if (differs && motive.length < 10)
        throw new ConflictException(
          'Le fond doit reprendre le montant compté à la fermeture (' +
            francs(previous) +
            '). Pour un montant différent, indiquez un motif d’au moins 10 caractères.',
        );
      const result = await tx.cashSession.create({
        data: { registerId: register, opening: amount, openedBy: actor },
      });
      await this.audit(tx, actor, cash.storeId, 'CASH_SESSION_OPENED', result.id, {
        opening: new Prisma.Decimal(amount).toFixed(2),
        previousCounted: previous?.toFixed(2) ?? null,
        ...(differs ? { reason: motive } : {}),
      });
      return result;
    });
  }

  private async session(tx: Prisma.TransactionClient, id: string, requireOpen = true) {
    if (requireOpen) await lockSession(tx, id);
    const session = await tx.cashSession.findUnique({
      where: { id },
      include: { register: { include: { store: true } } },
    });
    if (!session) throw new NotFoundException('Session introuvable.');
    if (requireOpen && session.closedAt) throw new ConflictException('Session clôturée.');
    return session;
  }

  private async balance(tx: Prisma.TransactionClient, id: string, opening: Prisma.Decimal) {
    const total = await tx.cashMovement.aggregate({
      where: { sessionId: id },
      _sum: { amount: true },
    });
    return opening.plus(total._sum.amount ?? 0);
  }

  private checkBalance(balance: Prisma.Decimal, amount: Prisma.Decimal) {
    const next = balance.plus(amount);
    if (next.lt(0)) throw new ConflictException('Solde de caisse insuffisant.');
    if (next.gt('9999999999999999.99')) throw new ConflictException('Solde maximal dépassé.');
  }

  move(id: string, amount: string, reason: string, key: string, actor: string) {
    return this.transaction(
      actor,
      async (tx) => {
        if (!validCashAmount(amount, true, false))
          throw new ConflictException('Montant du mouvement invalide.');
        const value = new Prisma.Decimal(amount);
        const existing = await tx.cashMovement.findUnique({
          where: { operationKey: key },
          include: {
            expensePayment: true,
            expenseRefund: true,
            supplierPayment: true,
            supplierPaymentReversal: true,
          },
        });
        if (existing) {
          if (
            existing.sessionId !== id ||
            !existing.amount.eq(value) ||
            existing.reason !== reason ||
            existing.actorId !== actor ||
            existing.transferKey ||
            existing.reversalOfId ||
            existing.paymentId ||
            existing.expensePayment ||
            existing.expenseRefund ||
            existing.supplierPayment ||
            existing.supplierPaymentReversal
          )
            throw new ConflictException('Clé opération déjà utilisée.');
          const {
            expensePayment: _payment,
            expenseRefund: _refund,
            supplierPayment: _supplierPayment,
            supplierPaymentReversal: _supplierReversal,
            ...movement
          } = existing;
          return movement;
        }
        const session = await this.session(tx, id);
        this.checkBalance(await this.balance(tx, id, session.opening), value);
        const result = await tx.cashMovement.create({
          data: { sessionId: id, amount: value, reason, operationKey: key, actorId: actor },
        });
        await this.audit(tx, actor, session.register.storeId, 'CASH_MOVEMENT_CREATED', result.id);
        return result;
      },
      WAIT_FOR_SALES,
    );
  }

  transfer(from: string, to: string, amount: string, key: string, actor: string) {
    return this.transaction(actor, async (tx) => {
      if (from === to || !validCashAmount(amount, false, false))
        throw new ConflictException('Transfert invalide.');
      const value = new Prisma.Decimal(amount);
      const previous = await tx.cashMovement.findUnique({ where: { operationKey: key } });
      if (previous) {
        const credit = await tx.cashMovement.findFirst({
          where: { transferKey: key, amount: { gt: 0 } },
        });
        if (
          previous.transferKey !== key ||
          previous.sessionId !== from ||
          !previous.amount.eq(value.negated()) ||
          previous.actorId !== actor ||
          !credit ||
          credit.sessionId !== to ||
          !credit.amount.eq(value) ||
          credit.actorId !== actor
        )
          throw new ConflictException('Clé opération déjà utilisée.');
        return { debit: previous, credit };
      }
      const source = await this.session(tx, from);
      const target = await this.session(tx, to);
      this.checkBalance(await this.balance(tx, from, source.opening), value.negated());
      this.checkBalance(await this.balance(tx, to, target.opening), value);
      const debit = await tx.cashMovement.create({
        data: {
          sessionId: from,
          amount: value.negated(),
          reason: 'Transfert sortant',
          operationKey: key,
          transferKey: key,
          actorId: actor,
        },
      });
      const credit = await tx.cashMovement.create({
        data: {
          sessionId: to,
          amount: value,
          reason: 'Transfert entrant',
          operationKey: randomUUID(),
          transferKey: key,
          actorId: actor,
        },
      });
      await this.audit(tx, actor, source.register.storeId, 'CASH_TRANSFER_DEBIT', debit.id);
      await this.audit(tx, actor, target.register.storeId, 'CASH_TRANSFER_CREDIT', credit.id);
      return { debit, credit };
    });
  }

  reverse(id: string, reason: string, key: string, actor: string) {
    return this.transaction(actor, async (tx) => {
      const previous = await tx.cashMovement.findUnique({ where: { operationKey: key } });
      if (previous) {
        if (previous.reversalOfId !== id || previous.reason !== reason || previous.actorId !== actor) {
          throw new ConflictException('Clé opération déjà utilisée.');
        }
        return previous;
      }
      const original = await tx.cashMovement.findUnique({
        where: { id },
        include: {
          expensePayment: true,
          expenseRefund: true,
          supplierPayment: true,
          supplierPaymentReversal: true,
          customerRefund: true,
        },
      });
      if (!original) throw new NotFoundException('Mouvement introuvable.');
      if (
        original.transferKey ||
        original.reversalOfId ||
        original.paymentId ||
        original.customerRefund ||
        original.expensePayment ||
        original.expenseRefund ||
        original.supplierPayment ||
        original.supplierPaymentReversal
      )
        throw new ConflictException('Mouvement non contrepassable individuellement.');
      const session = await this.session(tx, original.sessionId);
      const amount = original.amount.negated();
      this.checkBalance(await this.balance(tx, session.id, session.opening), amount);
      const result = await tx.cashMovement.create({
        data: {
          sessionId: session.id,
          amount,
          reason,
          operationKey: key,
          reversalOfId: id,
          actorId: actor,
        },
      });
      await this.audit(tx, actor, session.register.storeId, 'CASH_MOVEMENT_REVERSED', result.id);
      return result;
    });
  }

  reconcile(id: string, paymentId: string, key: string, actor: string) {
    return this.transaction(actor, async (tx) => {
      const previous = await tx.cashMovement.findUnique({ where: { operationKey: key } });
      if (previous) {
        if (previous.sessionId !== id || previous.paymentId !== paymentId || previous.actorId !== actor) {
          throw new ConflictException('Clé opération déjà utilisée.');
        }
        return previous;
      }
      const session = await this.session(tx, id);
      const payment = await tx.payment.findUnique({
        where: { id: paymentId },
        include: { reversals: true, order: { include: { lines: true } } },
      });
      if (!payment) throw new NotFoundException('Paiement introuvable.');
      if (
        payment.method !== 'CASH' ||
        payment.reversals.length > 0 ||
        payment.amount.lte(0) ||
        !payment.order.lines.length ||
        payment.order.lines.some((line) => line.storeId !== session.register.storeId)
      )
        throw new ConflictException('Paiement non rapprochable de cette caisse.');
      this.checkBalance(await this.balance(tx, id, session.opening), payment.amount);
      const result = await tx.cashMovement.create({
        data: {
          sessionId: id,
          amount: payment.amount,
          reason: 'Encaissement commercial',
          operationKey: key,
          paymentId,
          actorId: actor,
        },
      });
      await this.audit(tx, actor, session.register.storeId, 'CASH_PAYMENT_RECONCILED', result.id);
      return result;
    });
  }

  summary(id: string, actor: string) {
    return this.transaction(actor, async (tx) => {
      const session = await this.session(tx, id, false);
      const [incoming, outgoing] = await Promise.all([
        tx.cashMovement.aggregate({
          where: { sessionId: id, amount: { gt: 0 } },
          _sum: { amount: true },
          _count: true,
        }),
        tx.cashMovement.aggregate({
          where: { sessionId: id, amount: { lt: 0 } },
          _sum: { amount: true },
          _count: true,
        }),
      ]);
      const entries = incoming._sum.amount ?? new Prisma.Decimal(0);
      const exits = (outgoing._sum.amount ?? new Prisma.Decimal(0)).abs();
      const expected = session.opening.plus(entries).minus(exits);
      return {
        sessionId: id,
        opening: session.opening,
        entries,
        exits,
        expected,
        counted: session.counted,
        difference: session.counted?.minus(expected) ?? null,
        movementCount: incoming._count + outgoing._count,
        closedAt: session.closedAt,
      };
    });
  }

  close(id: string, counted: string, actor: string) {
    return this.transaction(
      actor,
      async (tx) => {
        if (!validCashAmount(counted)) throw new ConflictException('Montant compté invalide.');
        const session = await this.session(tx, id);
        const expected = await this.balance(tx, id, session.opening);
        const result = await tx.cashSession.update({
          where: { id },
          data: { counted, expected, closedAt: new Date(), closedBy: actor },
        });
        await this.audit(tx, actor, session.register.storeId, 'CASH_SESSION_CLOSED', id);
        return { ...result, difference: new Prisma.Decimal(counted).minus(expected) };
      },
      WAIT_FOR_SALES,
    );
  }
}
