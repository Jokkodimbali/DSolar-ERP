import { randomInt, randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { assertLocalIntegrationDatabase } from '../../../infrastructure/prisma/local-integration-database';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { ProformasService } from '../application/proformas.service';
import { PrismaOrdersRepository } from './prisma-orders.repository';
import { TreasuryRepository } from '../../treasury/infrastructure/treasury.repository';
import { PrismaInventoryRepository } from '../../inventory/infrastructure/prisma-inventory.repository';
import { PrismaTransfersRepository } from '../../inventory/infrastructure/prisma-transfers.repository';
import { PrismaDeliveriesRepository } from './prisma-deliveries.repository';
import { PrismaInvoicesRepository } from './prisma-invoices.repository';
import { PrismaPaymentsRepository } from './prisma-payments.repository';
import { PrismaProformasRepository } from './prisma-proformas.repository';

const integration = process.env.TREASURY_INTEGRATION === '1' ? describe : describe.skip;

integration('Commerciaux et administrateur en même temps PostgreSQL', () => {
  const prisma = new PrismaService();
  const proformas = new ProformasService(new PrismaProformasRepository(prisma));
  const orders = new PrismaOrdersRepository(prisma);
  const payments = new PrismaPaymentsRepository(prisma);
  const quoteNumber = () =>
    'PF-' +
    randomInt(36 ** 5)
      .toString(36)
      .padStart(5, '0')
      .toUpperCase();
  type Quote = { id: string; lines: { id: string }[] };

  async function setup() {
    assertLocalIntegrationDatabase(process.env);
    const suffix = randomUUID().replaceAll('-', '').slice(0, 5).toUpperCase();
    const seller = (fullName: string, code: 'COMMERCIAL' | 'ADMIN' = 'COMMERCIAL') =>
      prisma.user.create({
        data: {
          email: `${suffix}-${fullName}@example.test`,
          fullName,
          passwordHash: 'test',
          roles: {
            create: {
              role: {
                connectOrCreate: {
                  where: { code },
                  create: { code, name: code },
                },
              },
            },
          },
        },
      });
    const awa = await seller('Awa');
    // Ibou, administrateur, est le seul à pouvoir intervenir sur les devis d’Awa ; Moussa a ses clients.
    const ibou = await seller('Ibou', 'ADMIN');
    const moussa = await seller('Moussa');
    const store = await prisma.store.create({ data: { code: 'DUO-' + suffix, name: 'Magasin ' + suffix } });
    const product = await prisma.product.create({
      data: { sku: 'DUO-' + suffix, name: 'Batterie', prices: { create: { salePrice: '100.00' } } },
    });
    await prisma.storeStock.create({
      data: { storeId: store.id, productId: product.id, quantity: '50.000' },
    });
    const customerOf = (commercialId: string) =>
      prisma.customer.create({ data: { name: 'Client ' + suffix, commercialId } });
    const customers = new Map([
      [awa.id, (await customerOf(awa.id)).id],
      [moussa.id, (await customerOf(moussa.id)).id],
    ]);
    const input = (quantity: number, sellerId = awa.id) => ({
      customerId: customers.get(sellerId)!,
      lines: [
        { productId: product.id, storeId: store.id, quantity, unitPrice: 100, discount: 0, taxRate: 18 },
      ],
    });
    const quote = (await proformas.create({ number: 'PF-' + suffix, ...input(1) }, awa.id)) as Quote;
    return {
      awa,
      ibou,
      moussa,
      input,
      quote,
      store,
      product,
      suffix,
      seen: quote.lines.map((line) => line.id),
    };
  }

  afterAll(() => prisma.$disconnect());

  it('refuse d’écraser la modification d’un collègue et le nomme', async () => {
    const { awa, ibou, input, quote, seen } = await setup();
    const saved = (await proformas.update(quote.id, { ...input(5), seenLineIds: seen }, ibou.id)) as Quote;
    await expect(proformas.update(quote.id, { ...input(2), seenLineIds: seen }, awa.id)).rejects.toThrow(
      'modifié par Ibou',
    );
    const line = await prisma.proformaLine.findFirstOrThrow({ where: { proformaId: quote.id } });
    expect(line.quantity.toFixed()).toBe('5');
    const reopened = saved.lines.map((item) => item.id);
    await expect(
      proformas.update(quote.id, { ...input(2), seenLineIds: reopened }, awa.id),
    ).resolves.toBeDefined();
  });

  it('n’encaisse pas un devis dont le total a changé depuis son affichage', async () => {
    const { awa, ibou, input, quote, seen } = await setup();
    await proformas.update(quote.id, { ...input(5), seenLineIds: seen }, ibou.id);
    await expect(orders.validate(quote.id, awa.id, { mode: 'FULL', method: 'CHEQUE' }, seen)).rejects.toThrow(
      'modifié par Ibou',
    );
    expect(await prisma.salesOrder.count({ where: { proformaId: quote.id } })).toBe(0);
  });

  it('prévient le second vendeur que son encaissement n’est pas enregistré', async () => {
    const { awa, ibou, quote, seen } = await setup();
    const pay = { mode: 'FULL', method: 'CHEQUE' } as const;
    const first = (await orders.validate(quote.id, ibou.id, pay, seen)) as { id: string };
    await expect(orders.validate(quote.id, awa.id, pay, seen)).rejects.toThrow('déjà été validé par Ibou');
    // Le même vendeur peut relancer après une coupure, sans second encaissement.
    await expect(orders.validate(quote.id, ibou.id, pay, seen)).resolves.toMatchObject({ id: first.id });
    expect(await prisma.payment.count({ where: { orderId: first.id } })).toBe(1);
  });

  it('laisse quarante ventes simultanées aboutir et n’en oublie aucune à la clôture de caisse', async () => {
    const { awa, moussa, input, store, product, suffix } = await setup();
    const admin = await prisma.user.create({
      data: {
        email: `${suffix}-admin@example.test`,
        fullName: 'Admin',
        passwordHash: 'test',
        roles: {
          create: {
            role: {
              connectOrCreate: {
                where: { code: 'ADMIN' },
                create: { code: 'ADMIN', name: 'Administrateur' },
              },
            },
          },
        },
      },
    });
    const register = await prisma.cashRegister.create({ data: { storeId: store.id, name: 'Caisse' } });
    const treasury = new TreasuryRepository(prisma);
    const session = (await treasury.open(register.id, '0', admin.id)) as { id: string };
    const quotes = (await Promise.all(
      Array.from({ length: 40 }, (_, index) =>
        proformas.create(
          { number: quoteNumber(), ...input(1, (index % 2 ? awa : moussa).id) },
          (index % 2 ? awa : moussa).id,
        ),
      ),
    )) as Quote[];
    const [closing, ...sales] = await Promise.allSettled([
      new Promise((resolve) => setTimeout(resolve, 150)).then(() =>
        treasury.close(session.id, '0', admin.id),
      ),
      ...quotes.map((item, index) =>
        orders.validate(item.id, (index % 2 ? awa : moussa).id, { mode: 'FULL', method: 'CASH' }),
      ),
    ]);
    expect(sales.filter((sale) => sale.status === 'rejected')).toEqual([]);
    expect(closing.status).toBe('fulfilled');
    const [closed, cash, stock] = await Promise.all([
      prisma.cashSession.findUniqueOrThrow({ where: { id: session.id } }),
      prisma.cashMovement.aggregate({ where: { sessionId: session.id }, _sum: { amount: true } }),
      prisma.storeStock.findFirstOrThrow({ where: { storeId: store.id, productId: product.id } }),
    ]);
    expect(closed.expected?.toFixed(2)).toBe(
      (cash._sum.amount ?? 0).valueOf() === 0 ? '0.00' : cash._sum.amount!.toFixed(2),
    );
    expect(stock.reserved.toFixed()).toBe('40');
  }, 60_000);

  it('encaisse le solde même si un collègue émet la facture au même instant', async () => {
    const { awa, ibou, input, suffix } = await setup();
    const invoices = new PrismaInvoicesRepository(prisma);
    const refused: unknown[] = [];
    for (let index = 0; index < 8; index += 1) {
      const quote = (await proformas.create({ number: quoteNumber(), ...input(1) }, awa.id)) as Quote;
      const order = (await orders.validate(quote.id, awa.id, {
        mode: 'PARTIAL',
        method: 'CHEQUE',
        amount: '1.00',
      })) as { id: string; total: Prisma.Decimal };
      const draft = await invoices.createFromOrder(order.id, awa.id);
      const [payment] = await Promise.allSettled([
        payments.record(order.id, ibou.id, {
          amount: order.total.minus(1).toFixed(2),
          method: 'CHEQUE',
          idempotencyKey: `${suffix}-${index}`,
        }),
        new Promise((resolve) => setTimeout(resolve, index * 3)).then(() => invoices.issue(draft.id, awa.id)),
      ]);
      if (payment.status === 'rejected') refused.push(payment.reason);
      const saved = await prisma.invoice.findUniqueOrThrow({ where: { id: draft.id } });
      expect(saved.status).toBe('ISSUED');
    }
    expect(refused).toEqual([]);
  }, 60_000);

  it('laisse le magasinier ajuster le stock pendant que les ventes tournent', async () => {
    const { awa, moussa, input, store, product, suffix } = await setup();
    const keeper = await prisma.user.create({
      data: {
        email: `${suffix}-stock@example.test`,
        fullName: 'Magasinier',
        passwordHash: 'test',
        stores: { create: { storeId: store.id } },
      },
    });
    const inventory = new PrismaInventoryRepository(prisma);
    const sell = async (sellerId: string) => {
      for (let index = 0; index < 6; index += 1) {
        const quote = (await proformas.create(
          { number: quoteNumber(), ...input(1, sellerId) },
          sellerId,
        )) as Quote;
        await orders.validate(quote.id, sellerId, { mode: 'FULL', method: 'CHEQUE' });
      }
    };
    const adjust = async (direction: 'IN' | 'OUT') => {
      for (let index = 0; index < 6; index += 1)
        await inventory.adjust({
          storeId: store.id,
          productId: product.id,
          direction,
          quantity: direction === 'IN' ? '3' : '1',
          reason: 'Correction après comptage',
          operationKey: randomUUID(),
          actorId: keeper.id,
        });
    };
    const results = await Promise.allSettled([
      sell(awa.id),
      sell(moussa.id),
      sell(awa.id),
      sell(moussa.id),
      adjust('IN'),
      adjust('OUT'),
    ]);
    expect(results.filter((result) => result.status === 'rejected')).toEqual([]);
    const stock = await prisma.storeStock.findFirstOrThrow({
      where: { storeId: store.id, productId: product.id },
    });
    expect([stock.quantity.toFixed(), stock.reserved.toFixed()]).toEqual(['62', '24']);
  }, 60_000);

  it('ferme la caisse et enregistre une sortie pendant un flux continu de ventes', async () => {
    const { awa, moussa, input, store, suffix } = await setup();
    const admin = await prisma.user.create({
      data: {
        email: `${suffix}-caisse@example.test`,
        fullName: 'Admin',
        passwordHash: 'test',
        roles: {
          create: {
            role: {
              connectOrCreate: {
                where: { code: 'ADMIN' },
                create: { code: 'ADMIN', name: 'Administrateur' },
              },
            },
          },
        },
      },
    });
    const register = await prisma.cashRegister.create({ data: { storeId: store.id, name: 'Caisse' } });
    const treasury = new TreasuryRepository(prisma);
    const session = (await treasury.open(register.id, '1000', admin.id)) as { id: string };
    let selling = true;
    const sell = async (sellerId: string) => {
      while (selling) {
        const quote = (await proformas.create(
          { number: quoteNumber(), ...input(1, sellerId) },
          sellerId,
        )) as Quote;
        await orders.validate(quote.id, sellerId, { mode: 'FULL', method: 'CASH' });
      }
    };
    const flow = Promise.allSettled([sell(awa.id), sell(moussa.id), sell(awa.id), sell(moussa.id)]);
    await new Promise((resolve) => setTimeout(resolve, 300));
    const cash = await Promise.allSettled([
      treasury
        .move(session.id, '-100', 'Achat de fournitures', randomUUID(), admin.id)
        .then(() => treasury.close(session.id, '0', admin.id)),
    ]);
    selling = false;
    const sales = await flow;
    expect([...cash, ...sales].filter((result) => result.status === 'rejected')).toEqual([]);
    const [closed, total] = await Promise.all([
      prisma.cashSession.findUniqueOrThrow({ where: { id: session.id } }),
      prisma.cashMovement.aggregate({ where: { sessionId: session.id }, _sum: { amount: true } }),
    ]);
    expect(closed.expected?.toFixed(2)).toBe(closed.opening.plus(total._sum.amount ?? 0).toFixed(2));
  }, 60_000);

  it('dit clairement au second vendeur que la commande est déjà réglée ou livrée', async () => {
    const { awa, ibou, quote, store, product } = await setup();
    const order = await orders.validate(quote.id, awa.id, { mode: 'FULL', method: 'CHEQUE' });
    await expect(
      payments.record(order.id, ibou.id, { amount: '1.00', method: 'CHEQUE', idempotencyKey: randomUUID() }),
    ).rejects.toThrow('déjà entièrement réglée');
    const deliveries = new PrismaDeliveriesRepository(prisma);
    const line = { storeId: store.id, productId: product.id, quantity: '1' };
    const notes = [];
    for (const actor of [awa, ibou])
      notes.push(await deliveries.create(order.id, actor.id, { operationKey: randomUUID(), lines: [line] }));
    await deliveries.confirm(order.id, notes[0]!.id, awa.id);
    await expect(deliveries.confirm(order.id, notes[1]!.id, ibou.id)).rejects.toThrow(
      'déjà entièrement livrée',
    );
  });

  it('transfère du stock une seule fois pendant un flux continu de ventes', async () => {
    const { awa, moussa, input, store, product, suffix } = await setup();
    await prisma.storeStock.updateMany({ where: { storeId: store.id }, data: { quantity: 5000 } });
    const target = await prisma.store.create({ data: { code: 'CIB-' + suffix, name: 'Cible ' + suffix } });
    const transfers = new PrismaTransfersRepository(prisma);
    let selling = true;
    let sold = 0;
    const sell = async (sellerId: string) => {
      while (selling) {
        const quote = (await proformas.create(
          { number: quoteNumber(), ...input(1, sellerId) },
          sellerId,
        )) as Quote;
        await orders.validate(quote.id, sellerId, { mode: 'FULL', method: 'CHEQUE' });
        sold += 1;
      }
    };
    const flow = Promise.allSettled([
      sell(awa.id),
      sell(moussa.id),
      sell(awa.id),
      sell(moussa.id),
      sell(awa.id),
    ]);
    const move = async (index: number) => {
      const transfer = await transfers.create({
        number: `TR-${suffix}-${index}`,
        originId: store.id,
        destinationId: target.id,
        actorId: awa.id,
        lines: [{ productId: product.id, quantity: '2' }],
      });
      await transfers.approve(transfer.id, awa.id);
      // Deux personnes expédient le même transfert : une seule sortie de stock.
      await Promise.all([transfers.ship(transfer.id, awa.id), transfers.ship(transfer.id, moussa.id)]);
      await transfers.receive({
        id: transfer.id,
        actorId: awa.id,
        operationKey: randomUUID(),
        finalize: true,
        lines: [{ lineId: transfer.lines[0]!.id, received: '2', damaged: '0', missing: '0' }],
      });
    };
    const moves = await Promise.allSettled(Array.from({ length: 8 }, (_, index) => move(index)));
    selling = false;
    const sales = await flow;
    expect([...moves, ...sales].filter((result) => result.status === 'rejected')).toEqual([]);
    const quantities = await prisma.storeStock.findMany({ where: { productId: product.id } });
    const at = (id: string) => quantities.find((stock) => stock.storeId === id)!;
    expect(at(store.id).quantity.toFixed()).toBe('4984');
    expect(at(store.id).reserved.toFixed()).toBe(String(sold));
    expect(at(target.id).quantity.toFixed()).toBe('16');
  }, 60_000);
});
