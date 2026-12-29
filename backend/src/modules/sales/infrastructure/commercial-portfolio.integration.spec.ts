import { randomUUID } from 'node:crypto';
import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { assertLocalIntegrationDatabase } from '../../../infrastructure/prisma/local-integration-database';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { PrismaNotificationsRepository } from '../../notifications/infrastructure/prisma-notifications.repository';
import { PrismaOperationalSearchRepository } from '../../operational-search/infrastructure/prisma-operational-search.repository';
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

  it('laisse chaque commercial retrouver un client déjà enregistré et lui vendre sans attribution', async () => {
    const tag = randomUUID().slice(0, 6);
    const digits = '77' + String(Math.floor(1e6 + Math.random() * 9e6));
    const phone = digits.replace(/^(..)(...)(..)(..)$/, '$1 $2 $3 $4');
    const hers = await customers.create(
      { name: `Société Élevage ${tag}`, phone, email: `${tag}@example.test`, taxId: `00 ${tag} 2V3` },
      awa,
    );
    const free = await customerOf(admin, 'Sans responsable ' + tag);
    type Row = { id: string; phone: string | null; commercialId: string | null };
    const found = async (actorId: string, text?: string) =>
      (await search.search('customers', actorId, { search: text, limit: 100 })).items as Row[];
    const ids = async (actorId: string, text?: string) => (await found(actorId, text)).map((row) => row.id);

    // La recherche ignore accents, majuscules, ordre des mots, espaces et indicatif.
    for (const text of [
      `elevage ${tag}`,
      `${tag} SOCIETE`,
      phone,
      digits,
      `+221 ${digits}`,
      `+221 ${phone.slice(0, 6)}`,
      `${tag}@EXAMPLE.test`,
      `00${tag}2v3`,
    ])
      expect(await ids(ibou, text)).toContain(hers.id);
    expect(await ids(ibou, 'responsable ' + tag)).toEqual([free.id]);
    expect(await ids(ibou, 'introuvable ' + tag)).toEqual([]);
    // Sans recherche, il ne parcourt pas le fichier clients de toute l’équipe.
    expect(await ids(ibou)).not.toContain(hers.id);
    // Il voit les coordonnées, jamais quel collègue suit le client.
    expect((await found(ibou, digits))[0]).toMatchObject({ phone, commercialId: null, commercial: null });
    expect((await found(awa, digits))[0]).toMatchObject({ commercialId: awa, commercial: { id: awa } });
    expect(await customers.find(hers.id, ibou)).toMatchObject({
      phone,
      commercialId: null,
      commercial: null,
    });

    // La vente est à celui qui la fait ; la fiche reste à son responsable.
    const order = await sell(ibou, hers.id, partial);
    const invoice = (await invoices.createFromOrder(order.id, ibou)) as { id: string };
    const draft = await quote(ibou, free.id);
    const lines = [{ productId, storeId, quantity: 1, unitPrice: 1000, discount: 0, taxRate: 0 }];
    await proformas.update(draft.id, { customerId: hers.id, lines }, ibou);
    await proformas.update(draft.id, { customerId: hers.id, lines }, admin);
    const reminder = await workspace.createReminder(ibou, {
      customerId: hers.id,
      orderId: order.id,
      dueAt: today,
      note: 'Rappeler le solde',
    });
    expect(
      [
        order,
        reminder,
        await prisma.invoice.findUniqueOrThrow({ where: { id: invoice.id } }),
        await prisma.proforma.findUniqueOrThrow({ where: { id: draft.id } }),
        await prisma.customer.findUniqueOrThrow({ where: { id: hers.id } }),
        await prisma.customer.findUniqueOrThrow({ where: { id: free.id } }),
      ].map((row) => row.commercialId),
    ).toEqual([ibou, ibou, ibou, ibou, awa, null]);
    expect(await ids(ibou)).toContain(hers.id);
    expect(await orders.find(order.id, awa)).toBeNull();
    expect(await proformas.find(draft.id, awa)).toBeNull();
    expect((await search.search('orders', awa, { customerId: hers.id })).pagination.total).toBe(0);
    await expect(customers.update(hers.id, { name: 'Volé' }, ibou)).rejects.toBeInstanceOf(NotFoundException);
    // L’administrateur vend au nom du responsable du client.
    expect((await sell(admin, hers.id, full)).commercialId).toBe(awa);
  });

  it('ne recrée pas un client qui existe déjà', async () => {
    const tag = randomUUID().slice(0, 6);
    const phone = '77 ' + String(Math.floor(1e6 + Math.random() * 9e6));
    const name = `Société Élevage ${tag}`;
    const email = `${tag}@example.test`;
    const first = await customers.create({ name, phone, email }, awa);
    const again = (input: Parameters<typeof customers.create>[0], actorId = awa) =>
      customers.create(input, actorId);
    // Même téléphone écrit autrement, même e-mail, même nom sans accents ni majuscules.
    await expect(again({ name: 'Autre ' + tag, phone: '+221' + phone.replace(' ', '') })).rejects.toThrow(
      name,
    );
    await expect(again({ name: 'Autre ' + tag, email: email.toUpperCase() })).rejects.toThrow(name);
    await expect(again({ name: `  societe  elevage ${tag}` })).rejects.toThrow(ConflictException);
    // Un collègue apprend quelle fiche utiliser, sans devoir passer par l’administrateur.
    const refusal = again({ name: 'Autre ' + tag, phone }, ibou);
    await expect(refusal).rejects.toThrow(name);
    await expect(refusal).rejects.not.toThrow('administrateur');
    const sameTaxId = { name: 'NINEA ' + tag, taxId: `${tag} 2V3` };
    await again(sameTaxId);
    await expect(again({ ...sameTaxId, name: 'Autre NINEA ' + tag }, ibou)).rejects.not.toThrow(
      'administrateur',
    );
    // Deux personnes de même nom se distinguent par leur téléphone.
    const other = await again({ name, phone: '76 ' + String(Math.floor(1e6 + Math.random() * 9e6)) });
    await expect(customers.update(other.id, { phone }, awa)).rejects.toThrow(ConflictException);
    await expect(customers.update(first.id, { address: 'Dakar', phone }, awa)).resolves.toMatchObject({
      address: 'Dakar',
    });
    // Deux créations au même instant, puis une demande répétée avec la même clé.
    const twin = { name: 'Jumeau ' + tag };
    const both = await Promise.allSettled([again(twin), again(twin, ibou)]);
    expect(both.map((row) => row.status).sort()).toEqual(['fulfilled', 'rejected']);
    const operation = { key: 'test:' + tag, fingerprint: tag };
    const once = await customers.create({ name: 'Répété ' + tag }, awa, operation);
    expect((await customers.create({ name: 'Répété ' + tag }, awa, operation)).id).toBe(once.id);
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
      () => workspace.dashboard(ibou, month, awa),
    ];
    for (const attempt of refused) await expect(attempt()).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      workspace.createReminder(ibou, {
        customerId: customer.id,
        orderId: order.id,
        dueAt: today,
        note: 'Appeler',
      }),
    ).rejects.toThrow('n’appartient pas');
    await expect(customers.update(customer.id, { name: 'Volé' }, ibou)).rejects.toThrow();
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: customer.id } })).name).toBe(
      customer.name,
    );
  });

  it('montre les sorties de stock sans dire quel collègue a vendu', async () => {
    const order = await sell(awa, (await customerOf(awa)).id, full);
    const note = (await deliveries.create(order.id, awa, {
      lines: [{ productId, storeId, quantity: '1' }],
    })) as { id: string };
    await deliveries.confirm(order.id, note.id, awa);
    const movements = async (actorId: string) =>
      JSON.stringify(
        await new PrismaOperationalSearchRepository(prisma).search('stock-movements', actorId, { productId }),
      );
    expect(await movements(ibou)).toContain('"type":"DELIVERY"');
    expect(await movements(ibou)).not.toContain(awa);
    expect(await movements(ibou)).not.toContain(note.id);
    expect(await movements(admin)).toContain(note.id);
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

    const fatou = await user('Fatou Collègue', 'COMMERCIAL');
    const gone = await user('Modou Parti', 'COMMERCIAL');
    const kept = await sell(fatou, customer.id, partial);
    const keptDraft = await quote(fatou, customer.id);
    await workspace.createReminder(fatou, { customerId: customer.id, dueAt: today, note: 'Appeler' });
    const orphan = await sell(gone, customer.id, partial);
    await prisma.user.update({ where: { id: gone }, data: { status: 'DISABLED' } });

    await workspace.assignCustomer(admin, customer.id, ibou);

    expect(await orders.find(kept.id, fatou)).not.toBeNull();
    expect(await proformas.find(keptDraft.id, fatou)).not.toBeNull();
    expect((await workspace.dashboard(fatou, month)).reminders).toHaveLength(1);
    expect(await orders.find(orphan.id, ibou)).not.toBeNull();
    expect(await orders.find(open.id, ibou)).not.toBeNull();
    expect(await proformas.find(draft.id, ibou)).not.toBeNull();
    expect(await invoices.find(invoice.id, ibou)).not.toBeNull();
    expect(await orders.find(open.id, awa)).toBeNull();
    expect(await customers.find(customer.id, ibou)).toMatchObject({ commercialId: ibou });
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

  it('garde un seul vendeur par vente quand le client change de main au même instant', async () => {
    for (let round = 0; round < 8; round += 1) {
      const customer = await customerOf(awa);
      const [first, second] = [await quote(awa, customer.id), await quote(awa, customer.id)];
      const [, , assignment] = await Promise.allSettled([
        quote(awa, customer.id),
        orders.validate(first.id, awa, partial),
        workspace.assignCustomer(admin, customer.id, ibou),
        workspace.createReminder(awa, { customerId: customer.id, dueAt: today, note: 'Appeler' }),
        quote(awa, customer.id),
        orders.validate(second.id, awa, partial),
      ]);
      expect(assignment.status).toBe('fulfilled');
      const sales = await prisma.salesOrder.findMany({
        where: { customerId: customer.id },
        include: { proforma: true, invoices: true },
      });
      for (const { commercialId, proforma, invoices: billed } of sales) {
        expect([awa, ibou]).toContain(commercialId);
        expect([proforma, ...billed].map((row) => row?.commercialId)).toEqual(
          [proforma, ...billed].map(() => commercialId),
        );
      }
      // Les devis ouverts avant l’attribution ont suivi le client, vendus ou non.
      for (const { id } of [first, second])
        expect((await prisma.proforma.findUniqueOrThrow({ where: { id } })).commercialId).toBe(ibou);
    }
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
    await quote(ibou, hers.id);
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
    expect((await workspace.dashboard(admin, month, seller)).receivables[0]).toMatchObject({
      orderId: order.id,
      commercial: 'Fatou Mesure',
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

    expect((await workspace.dashboard(admin, month, awa)).reminders).toContainEqual(
      expect.objectContaining({ id: reminder.id, commercial: 'Awa Portefeuille' }),
    );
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
