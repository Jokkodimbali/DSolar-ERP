import { Prisma } from '@prisma/client';
import { enterCashPayment } from './cash-payment-entry';

describe('Entrée automatique des espèces en caisse', () => {
  const payment = { id: 'paiement', amount: new Prisma.Decimal(5000), method: 'CASH' };
  const txWith = (sessions: { id: string }[]) => {
    const tx = {
      cashSession: { findMany: jest.fn(async () => sessions) },
      cashMovement: { create: jest.fn(async () => ({ id: 'mouvement' })) },
      auditLog: { create: jest.fn(async () => ({})) },
    };
    return { tx, client: tx as unknown as Prisma.TransactionClient };
  };

  it('ajoute les espèces à la session ouverte du magasin et le journalise', async () => {
    const { tx, client } = txWith([{ id: 'session' }]);

    await enterCashPayment(client, payment, ['magasin'], 'vendeur');

    expect(tx.cashSession.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { closedAt: null, register: { storeId: 'magasin' } } }),
    );
    expect(tx.cashMovement.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        sessionId: 'session',
        amount: payment.amount,
        paymentId: 'paiement',
        actorId: 'vendeur',
      }),
    });
    expect(tx.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: 'CASH_PAYMENT_RECONCILED',
        entityId: 'mouvement',
        storeId: 'magasin',
      }),
    });
  });

  it.each([
    ['un règlement qui n’est pas en espèces', 'BANK_TRANSFER', ['magasin'], [{ id: 's' }]],
    ['aucune session ouverte', 'CASH', ['magasin'], []],
    ['deux sessions ouvertes, sans savoir laquelle', 'CASH', ['magasin'], [{ id: 's1' }, { id: 's2' }]],
    ['une commande sur plusieurs magasins', 'CASH', ['a', 'b'], [{ id: 's' }]],
  ])('laisse au rapprochement manuel %s', async (_cas, method, stores, sessions) => {
    const { tx, client } = txWith(sessions);

    await enterCashPayment(client, { ...payment, method }, stores, 'vendeur');

    expect(tx.cashMovement.create).not.toHaveBeenCalled();
    expect(tx.auditLog.create).not.toHaveBeenCalled();
  });
});
