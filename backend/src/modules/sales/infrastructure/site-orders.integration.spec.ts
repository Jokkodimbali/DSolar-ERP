import { randomUUID } from 'node:crypto';
import { ConflictException, NotFoundException } from '@nestjs/common';
import { assertLocalIntegrationDatabase } from '../../../infrastructure/prisma/local-integration-database';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { ProformasService } from '../application/proformas.service';
import { SalesDocumentsService } from '../application/sales-documents.service';
import { SiteOrdersService } from '../application/site-orders.service';
import { PrismaNotificationsRepository } from '../../notifications/infrastructure/prisma-notifications.repository';
import { PrismaDeliveriesRepository } from './prisma-deliveries.repository';
import { PrismaInvoicesRepository } from './prisma-invoices.repository';
import { PrismaOrdersRepository } from './prisma-orders.repository';
import { PrismaProformasRepository } from './prisma-proformas.repository';
import { PrismaSalesDocumentsRepository } from './prisma-sales-documents.repository';
import { SalesPdfRenderer } from './sales-pdf.renderer';

const integration = process.env.TREASURY_INTEGRATION === '1' ? describe : describe.skip;

integration('Commandes du site public', () => {
  const prisma = new PrismaService();
  const suffix = randomUUID().slice(0, 8);
  const sku = 'WEB-' + suffix;
  const proformas = new ProformasService(new PrismaProformasRepository(prisma));
  const documents = new SalesDocumentsService(
    new PrismaSalesDocumentsRepository(prisma),
    new SalesPdfRenderer(),
  );
  const service = new SiteOrdersService(prisma, proformas, documents);
  let actorId: string;
  let storeId: string;
  let productId: string;

  beforeAll(async () => {
    assertLocalIntegrationDatabase(process.env);
    const email = suffix + '-site@example.test';
    const actor = await prisma.user.create({
      data: {
        email,
        fullName: 'Compte du site',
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
    const store = await prisma.store.create({ data: { code: 'W' + suffix, name: 'Magasin web' } });
    const product = await prisma.product.create({
      data: {
        sku,
        name: 'Panneau web ' + suffix,
        prices: { create: { salePrice: '1000', purchasePrice: '500', validFrom: new Date(0) } },
        stocks: { create: { storeId: store.id, quantity: 3 } },
      },
    });
    actorId = actor.id;
    storeId = store.id;
    productId = product.id;
    if (!(await prisma.companySettings.findFirst()))
      await prisma.companySettings.create({
        data: {
          revision: 1,
          legalName: 'D-Solar',
          tradeName: 'D-Solar',
          taxId: '',
          registrationNumber: '',
          legalForm: '',
          address: 'Dakar',
          phone: '',
          email: '',
          website: '',
          logoUrl: '',
          stampUrl: '',
          signatureUrl: '',
          bankName: '',
          bankAccount: '',
          documentFooter: '',
        },
      });
    process.env.SITE_ACTOR_EMAIL = email;
  });
  afterAll(() => prisma.$disconnect());

  const order = (quantity: number, unitPriceTtc = 1180) => ({
    siteOrderId: randomUUID(),
    customer: { name: 'Awa ' + suffix, email: suffix + '-awa@example.test', phone: null, address: 'Adresse de livraison ' + suffix },
    lines: [{ sku, quantity, unitPriceTtc }],
  });

  it('crée un devis émis, une seule fois, et rend son PDF', async () => {
    const input = order(2);
    const first = await service.receive(input);
    const second = await service.receive(input);

    expect(second.reference).toBe(first.reference);
    expect(first).toMatchObject({ status: 'pending', paymentStatus: 'pending', reserved: false, invoiceNumber: null });
    const proforma = await prisma.proforma.findUniqueOrThrow({
      where: { id: first.reference },
      include: { lines: true },
    });
    expect(proforma.status).toBe('ISSUED');
    expect(proforma.total.toFixed(2)).toBe('2360.00');
    expect(proforma.lines.map((line) => line.productId)).toEqual([productId]);
    expect(proforma.deliveryAddress).toBe(input.customer.address);
    const pdf = await service.document(first.reference);
    expect(pdf.subarray(0, 4).toString()).toBe('%PDF');
  });

  it('conserve l’adresse de livraison par commande sans modifier la fiche client', async () => {
    const name = 'Client avec adresse ' + suffix;
    const email = suffix + '-address@example.test';
    const customer = await prisma.customer.create({
      data: { name, email, address: 'Adresse principale du client' },
    });
    const input = order(1);
    input.customer = { name, email, phone: null, address: 'Adresse de cette livraison' };

    const { reference } = await service.receive(input);
    const proforma = await prisma.proforma.findUniqueOrThrow({ where: { id: reference } });
    const storedCustomer = await prisma.customer.findUniqueOrThrow({ where: { id: customer.id } });

    expect(proforma.customerId).toBe(customer.id);
    expect(proforma.deliveryAddress).toBe('Adresse de cette livraison');
    expect(storedCustomer.address).toBe('Adresse principale du client');
  });

  it('refuse une quantité au-delà du stock disponible', async () => {
    await expect(service.receive(order(4))).rejects.toThrow(ConflictException);
  });

  it('accepte sur commande un article épuisé et prévient l’administrateur', async () => {
    const empty = 'VIDE-' + suffix;
    await prisma.product.create({
      data: {
        sku: empty,
        name: 'Batterie épuisée ' + suffix,
        prices: { create: { salePrice: '1000', purchasePrice: '500', validFrom: new Date(0) } },
      },
    });

    const { reference, number, status } = await service.receive({
      ...order(2),
      lines: [{ sku: empty, quantity: 2, unitPriceTtc: 1180 }],
    });

    expect(status).toBe('pending');
    const proforma = await prisma.proforma.findUniqueOrThrow({
      where: { id: reference },
      include: { lines: true },
    });
    expect(proforma.status).toBe('ISSUED');
    const stores = await prisma.store.findMany({
      where: { id: { in: proforma.lines.map((line) => line.storeId) } },
    });
    expect(stores.map((store) => store.status)).toEqual(['ACTIVE']);
    const feed = await new PrismaNotificationsRepository(prisma).feed(actorId);
    expect(feed.items.map((item) => item.title)).toContainEqual(
      expect.stringMatching(new RegExp(`^Nouvelle commande du site — Awa ${suffix} · ${number} · 2\\s360`)),
    );
  });

  it('refuse un prix qui n’est plus celui du catalogue', async () => {
    await expect(service.receive(order(1, 1000))).rejects.toThrow(ConflictException);
  });

  it('ne montre pas un devis qui ne vient pas du site', async () => {
    await expect(service.status(randomUUID())).rejects.toThrow(NotFoundException);
  });

  it('suit la vente jusqu’à la facture, qui remplace alors le devis', async () => {
    const orders = new PrismaOrdersRepository(prisma);
    const deliveries = new PrismaDeliveriesRepository(prisma);
    const invoices = new PrismaInvoicesRepository(prisma);
    const download = jest.spyOn(documents, 'download');
    const input = order(2);
    const { reference } = await service.receive(input);

    const sale = await orders.validate(reference, actorId);
    expect(sale.deliveryAddress).toBe(input.customer.address);
    expect(await service.status(reference)).toMatchObject({ status: 'pending', paymentStatus: 'pending', reserved: true });
    await prisma.salesOrder.update({
      where: { id: sale.id },
      data: { paymentStatus: 'PAID', amountPaid: sale.total },
    });
    expect(await service.status(reference)).toMatchObject({ status: 'paid', paymentStatus: 'paid', reserved: true });
    for (const status of ['shipped', 'delivered']) {
      const lines = [{ storeId, productId, quantity: '1' }];
      const delivery = await deliveries.create(sale.id, actorId, { lines });
      await deliveries.confirm(sale.id, delivery.id, actorId);
      expect(await service.status(reference)).toMatchObject({ status, invoiceNumber: null });
    }
    await service.document(reference);
    expect(download).toHaveBeenLastCalledWith('PROFORMA', reference, actorId);

    const invoice = await invoices.createFromOrder(sale.id, actorId);
    await invoices.issue(invoice.id, actorId);
    const invoiceDocument = await new PrismaSalesDocumentsRepository(prisma).find('INVOICE', invoice.id, actorId);
    expect(invoiceDocument).toMatchObject({ deliveryAddress: input.customer.address });
    const { number } = await prisma.invoice.findUniqueOrThrow({ where: { id: invoice.id } });
    expect(await service.status(reference)).toMatchObject({ status: 'delivered', invoiceNumber: number });
    await service.document(reference);
    expect(download).toHaveBeenLastCalledWith('INVOICE', invoice.id, actorId);
  });

  it('annule la commande du site avec son devis', async () => {
    const { reference } = await service.receive(order(1));
    await proformas.cancel(reference, actorId);
    expect(await service.status(reference)).toMatchObject({ status: 'cancelled', reserved: false });
  });
});
