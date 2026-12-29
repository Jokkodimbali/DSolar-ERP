import { randomUUID } from 'node:crypto';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { assertLocalIntegrationDatabase } from '../../../infrastructure/prisma/local-integration-database';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { PrismaNotificationsRepository } from '../../notifications/infrastructure/prisma-notifications.repository';
import { CommercialWorkspaceService } from '../application/commercial-workspace.service';
import { SalesDocumentsService } from '../application/sales-documents.service';
import { SalesRecordsService } from '../application/sales-records.service';
import { CommercialAlertsWorker } from './commercial-alerts.worker';
import { PrismaCommercialSearchRepository } from './prisma-commercial-search.repository';
import { PrismaCustomersRepository } from './prisma-customers.repository';
import { PrismaDeliveriesRepository } from './prisma-deliveries.repository';
import { PrismaInvoicesRepository } from './prisma-invoices.repository';
import { PrismaOrdersRepository } from './prisma-orders.repository';
import { PrismaPaymentsRepository } from './prisma-payments.repository';
import { PrismaProformasRepository } from './prisma-proformas.repository';
import { PrismaSalesDocumentsRepository } from './prisma-sales-documents.repository';
import { SalesPdfRenderer } from './sales-pdf.renderer';

const integration = process.env.TREASURY_INTEGRATION === '1' ? describe : describe.skip;

integration('Portefeuille commercial sur PostgreSQL', () => {
  const prisma = new PrismaService();
  const customers = new PrismaCustomersRepository(prisma);
  const proformas = new PrismaProformasRepository(prisma);
  const orders = new PrismaOrdersRepository(prisma);
  const payments = new PrismaPaymentsRepository(prisma);
  const invoices = new PrismaInvoicesRepository(prisma);
  const deliveries = new PrismaDeliveriesRepository(prisma);
  const documents = new PrismaSalesDocumentsRepository(prisma);
  const search = new PrismaCommercialSearchRepository(prisma);
  const records = new SalesRecordsService(
    prisma,
    new SalesDocumentsService(documents, new SalesPdfRenderer()),
  );
  const workspace = new CommercialWorkspaceService(prisma);
  const alerts = new CommercialAlertsWorker(prisma);
  const notifications = new PrismaNotificationsRepository(prisma);
  const month = new Date().toISOString().slice(0, 7);
  const today = new Date().toISOString().slice(0, 10);
  let admin = '';
  let awa = '';
  let ibou = '';
  let storeId = '';
  let productId = '';

  const user = async (name: string, role: 'ADMIN' | 'COMMERCIAL') =>
    (
      await prisma.user.create({
        data: {
          email: `${randomUUID()}@example.test`,
          fullName: name,
          passwordHash: 'test',
          roles: {
            create: {
              role: { connectOrCreate: { where: { code: role }, create: { code: role, name: role } } },
            },
          },
        },
      })
    ).id;
  const customerOf = (actorId: string, name = 'Client ' + randomUUID().slice(0, 6)) =>
    customers.create({ name }, actorId);
  const quote = (actorId: string, customerId: string) =>
    proformas.create(
      {
        customerId,
        lines: [{ productId, storeId, quantity: 1, unitPrice: 1000, discount: 0, taxRate: 0 }],
      },
      actorId,
    );
  type Order = { id: string; number: string; commercialId: string | null };
  const sell = async (
    actorId: string,
    customerId: string,
    payment: Parameters<PrismaOrdersRepository['validate']>[2],
  ) => (await orders.validate((await quote(actorId, customerId)).id, actorId, payment)) as Order;
  const full = { mode: 'FULL', method: 'MOBILE_MONEY' } as const;
  const partial = { mode: 'PARTIAL', method: 'MOBILE_MONEY', amount: '400.00' } as const;

  beforeAll(async () => {
    assertLocalIntegrationDatabase(process.env);
    admin = await user('Admin Portefeuille', 'ADMIN');
    awa = await user('Awa Portefeuille', 'COMMERCIAL');
    ibou = await user('Ibou Portefeuille', 'COMMERCIAL');
    const suffix = randomUUID().slice(0, 6).toUpperCase();
    storeId = (await prisma.store.create({ data: { code: 'PF-' + suffix, name: 'Magasin ' + suffix } })).id;
    const regime = await prisma.taxRegime.create({
      data: {
        code: 'EXO-' + suffix,
        name: 'Exonéré ' + suffix,
        rate: 0,
        legalBasis: 'Test',
        validFrom: new Date('2020-01-01'),
      },
    });
    productId = (
      await prisma.product.create({
        data: {
          sku: 'PF-' + suffix,
          name: 'Produit ' + suffix,
          taxRegimeId: regime.id,
          prices: { create: { salePrice: '1000.00' } },
        },
      })
    ).id;
    await prisma.storeStock.create({ data: { storeId, productId, quantity: 100 } });
  });
  afterAll(() => prisma.$disconnect());

  it('attribue au vendeur son client, son devis, sa commande et sa facture', async () => {
    const customer = await customerOf(awa);
    const proforma = await quote(awa, customer.id);
    const order = (await orders.validate(proforma.id, awa, full)) as Order;
    const invoice = await prisma.invoice.findFirstOrThrow({ where: { orderId: order.id } });
    expect(
      [
        await prisma.customer.findUniqueOrThrow({ where: { id: customer.id } }),
        await prisma.proforma.findUniqueOrThrow({ where: { id: proforma.id } }),
        order,
        invoice,
      ].map((row) => row.commercialId),
    ).toEqual([awa, awa, awa, awa]);
  });

  it('cache et protège toute la vente d’un collègue', async () => {
    const customer = await customerOf(awa);
    const draft = await quote(awa, customer.id);
    const order = await sell(awa, customer.id, partial);
    const payment = await prisma.payment.findFirstOrThrow({ where: { orderId: order.id } });
    const line = await prisma.salesOrderLine.findFirstOrThrow({ where: { orderId: order.id } });
    const note = (await deliveries.create(order.id, awa, {
      lines: [{ productId: line.productId, storeId, quantity: '1' }],
    })) as { id: string };

    expect(await customers.find(customer.id, ibou)).toBeNull();
    expect((await customers.list(ibou)).map((row) => row.id)).not.toContain(customer.id);
    expect(await proformas.find(draft.id, ibou)).toBeNull();
    expect(await orders.find(order.id, ibou)).toBeNull();
    expect(await deliveries.find(order.id, note.id, ibou)).toBeNull();
    for (const kind of ['customers', 'proformas', 'orders', 'deliveries', 'payments', 'invoices'] as const) {
      const mine = await search.search(kind, awa, { customerId: customer.id });
      const theirs = await search.search(kind, ibou, { customerId: customer.id });
      if (kind !== 'customers' && kind !== 'invoices') expect(mine.pagination.total).toBeGreaterThan(0);
      expect(JSON.stringify(theirs.items)).not.toContain(customer.id);
      expect(JSON.stringify(theirs.items)).not.toContain(order.id);
    }
    expect(await documents.find('PAYMENT', payment.id, ibou, order.id)).toBeNull();
    expect(await documents.find('PROFORMA', draft.id, ibou)).toBeNull();

    const refused = [
      () => quote(ibou, customer.id),
      () => orders.validate(draft.id, ibou, full),
      () => orders.cancel(order.id, ibou),
      () => payments.list(order.id, ibou),
      () =>
        payments.record(order.id, ibou, {
          amount: '600.00',
          method: 'MOBILE_MONEY',
          idempotencyKey: randomUUID(),
        }),
      () => deliveries.confirm(order.id, note.id, ibou),
      () => deliveries.cancel(order.id, note.id, ibou),
      () => invoices.createFromOrder(order.id, ibou),
      () => records.orderTicket(order.id, ibou),
      () => records.archive('PROFORMA', draft.id, ibou),
      () => workspace.setPaymentDueAt(ibou, order.id, today),
      () => workspace.createReminder(ibou, { customerId: customer.id, dueAt: today, note: 'Appeler' }),
      () => workspace.dashboard(ibou, month, awa),
    ];
    for (const attempt of refused) await expect(attempt()).rejects.toBeInstanceOf(ForbiddenException);
    await expect(customers.update(customer.id, { name: 'Volé' }, ibou)).rejects.toThrow();
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: customer.id } })).name).toBe(
      customer.name,
    );
  });

  it('réserve l’attribution et les objectifs à l’administrateur', async () => {
    const customer = await customerOf(awa);
    await expect(workspace.assignCustomer(awa, customer.id, ibou)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      workspace.setGoal(awa, awa, { month, revenue: '1', sales: 1, collected: '1' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(workspace.assignCustomer(admin, customer.id, admin)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('confie les ventes en cours au nouveau responsable et laisse les ventes soldées au premier', async () => {
    const customer = await customerOf(awa);
    const paid = await sell(awa, customer.id, full);
    const open = await sell(awa, customer.id, partial);
    const draft = await quote(awa, customer.id);
    const invoice = (await invoices.createFromOrder(open.id, awa)) as { id: string };
    await invoices.issue(invoice.id, awa);

    await workspace.assignCustomer(admin, customer.id, ibou);

    expect(await orders.find(open.id, ibou)).not.toBeNull();
    expect(await proformas.find(draft.id, ibou)).not.toBeNull();
    expect(await invoices.find(invoice.id, ibou)).not.toBeNull();
    expect(await orders.find(open.id, awa)).toBeNull();
    expect(await customers.find(customer.id, awa)).toBeNull();
    expect(await orders.find(paid.id, awa)).not.toBeNull();
    expect(await orders.find(paid.id, ibou)).toBeNull();
    // La facture émise reste intouchable pour tout le reste.
    await expect(
      prisma.invoice.update({ where: { id: invoice.id }, data: { totalTtc: 1 } }),
    ).rejects.toThrow();
    const feed = await notifications.feed(ibou);
    expect(feed.items.map((item) => item.title)).toContain(
      `Nouveau client dans votre portefeuille — ${customer.name}`,
    );
  });

  it('attribue l’historique d’un client créé par l’administrateur', async () => {
    const customer = await customerOf(admin);
    const order = await sell(admin, customer.id, full);
    expect(order.commercialId).toBeNull();
    expect(await orders.find(order.id, awa)).toBeNull();
    await workspace.assignCustomer(admin, customer.id, awa);
    expect(await orders.find(order.id, awa)).not.toBeNull();
    expect((await search.search('customers', admin, { search: customer.name })).items[0]).toMatchObject({
      commercial: { id: awa, fullName: 'Awa Portefeuille' },
    });
  });

  it('filtre les clients par responsable sans élargir le portefeuille d’un commercial', async () => {
    const name = 'Filtre ' + randomUUID().slice(0, 8);
    const free = await customerOf(admin, name + ' libre');
    const hers = await customerOf(awa, name + ' Awa');
    const ids = async (actorId: string, query: { status?: string; commercialId?: string }) =>
      (await search.search('customers', actorId, { ...query, search: name })).items.map(
        (item) => (item as { id: string }).id,
      );
    expect(await ids(admin, {})).toEqual(expect.arrayContaining([free.id, hers.id]));
    expect(await ids(admin, { status: 'UNASSIGNED' })).toEqual([free.id]);
    expect(await ids(admin, { commercialId: awa })).toEqual([hers.id]);
    expect(await ids(ibou, { status: 'UNASSIGNED' })).toEqual([]);
    expect(await ids(ibou, { commercialId: awa })).toEqual([]);
    expect(await ids(awa, { status: 'UNASSIGNED' })).toEqual([]);
  });

  it('mesure chaque commercial et l’équipe avec les mêmes chiffres', async () => {
    const seller = await user('Fatou Mesure', 'COMMERCIAL');
    const customer = await customerOf(seller);
    await sell(seller, customer.id, full);
    const order = await sell(seller, customer.id, { ...partial, balanceDueAt: '2026-01-31' });
    await quote(seller, customer.id);
    await quote(seller, customer.id);
    await workspace.setGoal(admin, seller, { month, revenue: '5000', sales: 4, collected: '2800' });

    const mine = await workspace.dashboard(seller, month);
    expect(mine).toMatchObject({
      commercialId: seller,
      revenue: '1000.00',
      sales: 2,
      salesAmount: '2000.00',
      collected: '1400.00',
      outstanding: '600.00',
      overdue: '600.00',
      proformas: 4,
      converted: 2,
      conversionRate: 50,
      targets: { revenue: '5000.00', sales: 4, collected: '2800.00' },
      receivablesTotal: 1,
      team: [],
    });
    expect(mine.receivables[0]).toMatchObject({ orderId: order.id, outstanding: '600.00', overdue: true });
    expect(mine.monthly).toHaveLength(6);
    expect(mine.monthly[5]).toEqual({ month, revenue: '1000.00', collected: '1400.00', sales: 2 });

    const all = await workspace.dashboard(admin, month);
    expect(all.team.find((row) => row.commercialId === seller)).toMatchObject({
      name: 'Fatou Mesure',
      revenue: mine.revenue,
      collected: mine.collected,
      outstanding: mine.outstanding,
      targets: mine.targets,
    });
    const total = all.team.reduce((sum, row) => sum + Number(row.collected), 0);
    expect(total.toFixed(2)).toBe(all.collected);
    // Un commercial ne reçoit jamais la comparaison de l’équipe.
    expect(JSON.stringify(mine)).not.toContain('Awa Portefeuille');
  });

  it('prévient une seule fois, et seulement le commercial concerné', async () => {
    const customer = await customerOf(awa);
    const order = await sell(awa, customer.id, partial);
    await workspace.setPaymentDueAt(awa, order.id, '2026-01-31');
    const reminder = await workspace.createReminder(awa, {
      customerId: customer.id,
      orderId: order.id,
      dueAt: today,
      note: 'Rappeler le solde',
    });
    const tonight = new Date(today + 'T23:00:00.000Z');
    await Promise.all([alerts.run(tonight), alerts.run(tonight)]);
    await alerts.run(tonight);
    for (const entityId of [reminder.id, order.id])
      expect(
        await prisma.auditLog.count({
          where: { entityId, action: { in: ['CUSTOMER_REMINDER_DUE', 'PAYMENT_OVERDUE'] } },
        }),
      ).toBe(1);

    const titles = async (actor: string) =>
      (await notifications.feed(actor, { page: 1, limit: 100 })).items.map((item) => item.title);
    expect(await titles(awa)).toEqual(
      expect.arrayContaining([
        `Relance client à faire — ${customer.name} · Rappeler le solde`,
        `Échéance de paiement dépassée — ${customer.name} · ${order.number} · 600 FCFA`,
        `Règlement client enregistré — ${order.number} · 400 FCFA`,
      ]),
    );
    expect((await titles(ibou)).join()).not.toContain(order.number);
    expect((await titles(ibou)).join()).not.toContain(customer.name);
    expect((await titles(admin)).join()).toContain(`Échéance de paiement dépassée — ${customer.name}`);

    // Une nouvelle échéance réarme l’alerte ; une relance terminée ne revient pas.
    await workspace.completeReminder(awa, reminder.id);
    expect((await workspace.dashboard(awa, month)).reminders.map((row) => row.id)).not.toContain(reminder.id);
    await workspace.setPaymentDueAt(awa, order.id, '2026-02-28');
    await alerts.run(tonight);
    expect(await prisma.auditLog.count({ where: { entityId: order.id, action: 'PAYMENT_OVERDUE' } })).toBe(2);
  });

  it('refuse les dates et les commandes incohérentes', async () => {
    const customer = await customerOf(awa);
    const other = await sell(awa, (await customerOf(awa)).id, partial);
    const reminder = { customerId: customer.id, dueAt: today, note: 'Appeler' };
    await expect(async () =>
      workspace.createReminder(awa, { ...reminder, dueAt: '2026-01-01' }),
    ).rejects.toThrow('passée');
    await expect(async () => workspace.createReminder(awa, { ...reminder, note: '   ' })).rejects.toThrow(
      'note',
    );
    await expect(workspace.createReminder(awa, { ...reminder, orderId: other.id })).rejects.toThrow(
      'n’appartient pas',
    );
    const paid = await sell(awa, customer.id, full);
    await expect(workspace.setPaymentDueAt(awa, paid.id, today)).rejects.toThrow('plus rien à encaisser');
    await expect(workspace.dashboard(awa, '2026-13')).rejects.toThrow('Mois invalide');
  });
});
