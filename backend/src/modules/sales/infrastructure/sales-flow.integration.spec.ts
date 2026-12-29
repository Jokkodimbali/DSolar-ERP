import { readReceivableGroups } from '../../../shared/receivables-query';
import { randomUUID } from 'node:crypto';
import { ConflictException, NotFoundException } from '@nestjs/common';
import { assertLocalIntegrationDatabase } from '../../../infrastructure/prisma/local-integration-database';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { OrdersService } from '../application/orders.service';
import { PaymentsService } from '../application/payments.service';
import { SalesRecordsService } from '../application/sales-records.service';
import { ProformasService } from '../application/proformas.service';
import { SalesDocumentsService } from '../application/sales-documents.service';
import { TreasuryRepository } from '../../treasury/infrastructure/treasury.repository';
import { PrismaProformasRepository } from './prisma-proformas.repository';
import { PrismaCreditNotesRepository } from './prisma-credit-notes.repository';
import { PrismaOrdersRepository } from './prisma-orders.repository';
import { PrismaPaymentsRepository } from './prisma-payments.repository';
import { PrismaInvoicesRepository } from './prisma-invoices.repository';
import { PrismaDeliveriesRepository } from './prisma-deliveries.repository';
import { PrismaSalesDocumentsRepository } from './prisma-sales-documents.repository';
import { PrismaCommercialSearchRepository } from './prisma-commercial-search.repository';
import { SalesPdfRenderer } from './sales-pdf.renderer';

const integration = process.env.TREASURY_INTEGRATION === '1' ? describe : describe.skip;

integration('Parcours commercial réel PostgreSQL', () => {
  it('conserve les montants, le stock, les droits et les deux versements de bout en bout', async () => {
    assertLocalIntegrationDatabase(process.env);
    const prisma = new PrismaService();
    const suffix = randomUUID().replaceAll('-', '').slice(0, 5).toUpperCase();
    try {
      const actor = await prisma.user.create({
        data: {
          email: suffix + '-sales@example.test',
          fullName: 'Vendeur CI',
          passwordHash: 'test',
          roles: {
            create: {
              role: {
                connectOrCreate: {
                  where: { code: 'COMMERCIAL' },
                  create: { code: 'COMMERCIAL', name: 'Commercial' },
                },
              },
            },
          },
        },
      });
      const outsider = await prisma.user.create({
        data: {
          email: suffix + '-outside@example.test',
          fullName: 'Autre CI',
          passwordHash: 'test',
          roles: {
            create: {
              role: {
                connectOrCreate: {
                  where: { code: 'COMMERCIAL' },
                  create: { code: 'COMMERCIAL', name: 'Commercial' },
                },
              },
            },
          },
        },
      });
      const store = await prisma.store.create({ data: { code: 'SALE-' + suffix, name: 'Magasin CI' } });
      await prisma.userStoreAccess.create({ data: { userId: actor.id, storeId: store.id } });
      const product = await prisma.product.create({
        data: {
          sku: 'SALE-' + suffix,
          name: 'Centrale CI',
          isSolarPlant: true,
          prices: { create: { salePrice: '100.00' } },
        },
      });
      await prisma.storeStock.create({
        data: { storeId: store.id, productId: product.id, quantity: '10.000' },
      });
      const customer = await prisma.customer.create({
        data: { name: 'Client CI ' + suffix, phone: '+221771234567', commercialId: actor.id },
      });
      const proformas = new ProformasService(new PrismaProformasRepository(prisma));
      const orders = new PrismaOrdersRepository(prisma);
      const payments = new PaymentsService(new PrismaPaymentsRepository(prisma));
      const invoices = new PrismaInvoicesRepository(prisma);
      const deliveries = new PrismaDeliveriesRepository(prisma);
      const documents = new SalesDocumentsService(
        new PrismaSalesDocumentsRepository(prisma),
        new SalesPdfRenderer(),
      );
      const admin = await prisma.user.create({
        data: {
          email: suffix + '-admin@example.test',
          fullName: 'Admin CI',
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
      await proformas.create(
        {
          number: 'PF-' + suffix,
          customerId: customer.id,
          lines: [
            {
              productId: product.id,
              storeId: store.id,
              quantity: 2,
              unitPrice: 100,
              discount: 10,
              taxRate: 18,
            },
          ],
        },
        admin.id,
      );
      // Le vendeur ne peut pas vendre sous le prix catalogue.
      await expect(
        proformas.create(
          {
            customerId: customer.id,
            lines: [
              {
                productId: product.id,
                storeId: store.id,
                quantity: 1,
                unitPrice: 99.99,
                discount: 0,
                taxRate: 18,
              },
            ],
          },
          actor.id,
        ),
      ).rejects.toThrow('prix catalogue');
      const proforma = await prisma.proforma.findUniqueOrThrow({
        where: { number: 'PF-' + suffix.toUpperCase() },
      });
      expect(proforma.total.toFixed(2)).toBe('224.20');
      expect((await documents.download('PROFORMA', proforma.id, actor.id)).subarray(0, 8).toString()).toBe(
        '%PDF-1.4',
      );
      await expect(documents.download('PROFORMA', proforma.id, outsider.id)).rejects.toBeInstanceOf(
        NotFoundException,
      );
      await proformas.issue(proforma.id, actor.id);
      await proformas.accept(proforma.id, actor.id);
      const order = await orders.convert(proforma.id, actor.id);
      await orders.confirm(order.id, actor.id);
      const balance = () =>
        prisma.storeStock.findUniqueOrThrow({
          where: { storeId_productId: { storeId: store.id, productId: product.id } },
        });
      expect((await balance()).reserved.toFixed(3)).toBe('2.000');
      const invoice = await invoices.createFromOrder(order.id, actor.id);
      await expect(orders.cancel(order.id, actor.id)).rejects.toBeInstanceOf(ConflictException);
      await invoices.issue(invoice.id, actor.id);
      await expect(orders.cancel(order.id, actor.id)).rejects.toBeInstanceOf(ConflictException);
      const first = { amount: '100.00', method: 'CASH' as const, idempotencyKey: randomUUID() };
      await payments.record(order.id, actor.id, first);
      await payments.record(order.id, actor.id, first);
      expect(await payments.summary(order.id, actor.id)).toMatchObject({
        paid: '100.00',
        remaining: '124.20',
        activeInstallments: 1,
        nextPaymentMustSettle: true,
        consistent: true,
      });
      await expect(
        payments.record(order.id, actor.id, {
          ...first,
          idempotencyKey: randomUUID(),
          amount: '1.00',
        }),
      ).rejects.toBeInstanceOf(ConflictException);
      const line = await prisma.invoiceLine.findFirstOrThrow({ where: { invoiceId: invoice.id } });
      const credits = new PrismaCreditNotesRepository(prisma);
      await credits.issue(invoice.id, actor.id, '11.80', 'Correction tarifaire CI', [
        { invoiceLineId: line.id, netAmount: '10.00' },
      ]);
      await expect(
        payments.record(order.id, actor.id, { ...first, amount: '124.20', idempotencyKey: randomUUID() }),
      ).rejects.toBeInstanceOf(ConflictException);
      await payments.record(order.id, actor.id, { ...first, amount: '112.40', idempotencyKey: randomUUID() });
      expect(await payments.summary(order.id, actor.id)).toMatchObject({
        paid: '212.40',
        credited: '11.80',
        netPaymentStatus: 'PAID',
        remaining: '0.00',
        activeInstallments: 2,
        consistent: true,
        canRecord: false,
      });
      const groups = await readReceivableGroups(prisma, order.id);
      expect(groups).toEqual([
        {
          status: 'PAID',
          count: 1,
          total: '224.20',
          credited: '11.80',
          paid: '212.40',
          outstanding: '0.00',
          overpaid: '0.00',
        },
      ]);
      expect(invoice.totalHt.toFixed(2)).toBe('190.00');
      expect(invoice.totalTax.toFixed(2)).toBe('34.20');
      expect(invoice.totalTtc.toFixed(2)).toBe(order.total.toFixed(2));
      await expect(documents.download('INVOICE', invoice.id, outsider.id)).rejects.toBeInstanceOf(
        NotFoundException,
      );
      const deliveryCommand = {
        operationKey: randomUUID(),
        lines: [{ storeId: store.id, productId: product.id, quantity: '2.000' }],
      };
      const note = await deliveries.create(order.id, actor.id, deliveryCommand);
      expect((await deliveries.create(order.id, actor.id, deliveryCommand)).id).toBe(note.id);
      const progress = await deliveries.progress(order.id, actor.id);
      expect(progress.lines[0]?.remaining).toBe('2.000');
      await expect(deliveries.progress(order.id, outsider.id)).rejects.toBeInstanceOf(NotFoundException);
      await deliveries.confirm(order.id, note.id, actor.id);
      expect((await deliveries.create(order.id, actor.id, deliveryCommand)).id).toBe(note.id);
      expect((await deliveries.progress(order.id, actor.id)).lines[0]?.remaining).toBe('0.000');
      expect((await balance()).quantity.toFixed(3)).toBe('8.000');
      expect((await balance()).reserved.toFixed(3)).toBe('0.000');
      expect((await prisma.salesOrder.findUniqueOrThrow({ where: { id: order.id } })).status).toBe(
        'DELIVERED',
      );
      const payment = await prisma.payment.findUniqueOrThrow({
        where: { idempotencyKey: first.idempotencyKey },
      });
      for (const [kind, id] of [
        ['DELIVERY', note.id],
        ['PAYMENT', payment.id],
      ] as const) {
        expect((await documents.download(kind, id, actor.id, order.id)).subarray(0, 8).toString()).toBe(
          '%PDF-1.4',
        );
        await expect(documents.download(kind, id, outsider.id, order.id)).rejects.toBeInstanceOf(
          NotFoundException,
        );
        await expect(documents.download(kind, id, actor.id, randomUUID())).rejects.toBeInstanceOf(
          NotFoundException,
        );
      }
      const search = new PrismaCommercialSearchRepository(prisma);
      const proformaSearch = await search.search('proformas', actor.id, {
        customerId: customer.id,
        page: 1,
        limit: 1,
      });
      expect(proformaSearch.items[0]).toMatchObject({
        customerName: customer.name,
        customerPhone: customer.phone,
      });
      for (const kind of ['proformas', 'orders', 'invoices', 'deliveries', 'payments'] as const) {
        const result = await search.search(kind, actor.id, { customerId: customer.id, page: 1, limit: 1 });
        expect(result.items).toHaveLength(1);
        expect(result.pagination.total).toBe(kind === 'payments' ? 2 : 1);
        expect((await search.search(kind, outsider.id, { customerId: customer.id })).pagination.total).toBe(
          0,
        );
      }
      const searched = await search.search('orders', actor.id, {
        customerId: customer.id,
        search: order.number,
        status: 'DELIVERED',
      });
      expect(searched.pagination.total).toBe(1);
      expect(
        (await search.search('orders', actor.id, { customerId: customer.id, status: 'DRAFT' })).pagination
          .total,
      ).toBe(0);
      expect(
        (await search.search('payments', actor.id, { customerId: customer.id, page: 2, limit: 1 })).items,
      ).toHaveLength(1);
      expect(await prisma.payment.count({ where: { orderId: order.id } })).toBe(2);
      expect(await prisma.stockMovement.count({ where: { referenceId: note.id } })).toBe(1);
    } finally {
      await prisma.$disconnect();
    }
  }, 60000);
});

integration('Validation d’un devis en une seule opération', () => {
  it('réserve le stock, ou ne change rien s’il manque', async () => {
    assertLocalIntegrationDatabase(process.env);
    const prisma = new PrismaService();
    const suffix = randomUUID().replaceAll('-', '').slice(0, 5).toUpperCase();
    try {
      const actor = await prisma.user.create({
        data: {
          email: suffix + '-valid@example.test',
          fullName: 'Vendeur CI',
          passwordHash: 'test',
          roles: {
            create: {
              role: {
                connectOrCreate: {
                  where: { code: 'COMMERCIAL' },
                  create: { code: 'COMMERCIAL', name: 'Commercial' },
                },
              },
            },
          },
        },
      });
      const store = await prisma.store.create({ data: { code: 'VAL-' + suffix, name: 'Magasin CI' } });
      await prisma.userStoreAccess.create({ data: { userId: actor.id, storeId: store.id } });
      const product = await prisma.product.create({
        data: { sku: 'VAL-' + suffix, name: 'Panneau CI', prices: { create: { salePrice: '100.00' } } },
      });
      const stock = { storeId_productId: { storeId: store.id, productId: product.id } };
      await prisma.storeStock.create({ data: { storeId: store.id, productId: product.id, quantity: '3' } });
      const customer = await prisma.customer.create({
        data: { name: 'Client CI ' + suffix, phone: '+221771234568', commercialId: actor.id },
      });
      const proformas = new ProformasService(new PrismaProformasRepository(prisma));
      const orders = new PrismaOrdersRepository(prisma);
      const quote = (quantity: number) =>
        proformas.create(
          {
            customerId: customer.id,
            lines: [
              {
                productId: product.id,
                storeId: store.id,
                quantity,
                unitPrice: 100,
                discount: 0,
                taxRate: 18,
              },
            ],
          },
          actor.id,
        ) as Promise<{ id: string }>;

      const tooLarge = await quote(5);
      await expect(orders.validate(tooLarge.id, actor.id)).rejects.toThrow('Stock disponible insuffisant');
      expect((await prisma.proforma.findUniqueOrThrow({ where: { id: tooLarge.id } })).status).toBe('DRAFT');
      expect(await prisma.salesOrder.count({ where: { proformaId: tooLarge.id } })).toBe(0);
      expect((await prisma.storeStock.findUniqueOrThrow({ where: stock })).reserved.toFixed()).toBe('0');

      const fitting = await quote(2);
      const order = await orders.validate(fitting.id, actor.id);
      expect(order.status).toBe('CONFIRMED');
      expect((await prisma.proforma.findUniqueOrThrow({ where: { id: fitting.id } })).status).toBe(
        'ACCEPTED',
      );
      expect((await prisma.storeStock.findUniqueOrThrow({ where: stock })).reserved.toFixed()).toBe('2');
      // Relancer la validation ne crée ni deuxième commande ni deuxième réservation.
      expect((await orders.validate(fitting.id, actor.id)).id).toBe(order.id);
      expect((await prisma.storeStock.findUniqueOrThrow({ where: stock })).reserved.toFixed()).toBe('2');

      // Paiement total à la validation : la commande est soldée et a son ticket.
      const records = new SalesRecordsService(prisma, {} as SalesDocumentsService);
      const service = new OrdersService(orders, records);
      await prisma.storeStock.update({ where: stock, data: { quantity: '20' } });
      const paidQuote = await quote(1);
      const paid = (await service.validate(paidQuote.id, actor.id, {
        mode: 'FULL',
        method: 'CASH',
      })) as { id: string; paymentStatus: string };
      expect(paid.paymentStatus).toBe('PAID');
      expect(await prisma.cashTicket.count({ where: { sourceId: paid.id } })).toBe(1);

      // Deux tranches : aucun ticket avant le solde.
      const payments = new PaymentsService(new PrismaPaymentsRepository(prisma), records);
      const partQuote = await quote(1);
      const part = (await service.validate(partQuote.id, actor.id, {
        mode: 'PARTIAL',
        method: 'CASH',
        amount: '50.00',
      })) as { id: string; paymentStatus: string };
      expect(part.paymentStatus).toBe('PARTIALLY_PAID');
      expect(await prisma.cashTicket.count({ where: { sourceId: part.id } })).toBe(0);
      await payments.record(part.id, actor.id, {
        amount: '68.00',
        method: 'CASH',
        idempotencyKey: randomUUID(),
      });
      expect(await prisma.cashTicket.count({ where: { sourceId: part.id } })).toBe(1);

      // Une tranche égale au total est refusée et rien n'est validé.
      const wrong = await quote(1);
      await expect(
        service.validate(wrong.id, actor.id, { mode: 'PARTIAL', method: 'CASH', amount: '118.00' }),
      ).rejects.toThrow('inférieure au total');
      expect((await prisma.proforma.findUniqueOrThrow({ where: { id: wrong.id } })).status).toBe('DRAFT');
    } finally {
      await prisma.$disconnect();
    }
  });

  it('facture automatiquement la commande dès qu’elle est entièrement payée', async () => {
    assertLocalIntegrationDatabase(process.env);
    const prisma = new PrismaService();
    const suffix = randomUUID().replaceAll('-', '').slice(0, 5).toUpperCase();
    try {
      const admin = await prisma.user.create({
        data: {
          email: suffix + '-auto@example.test',
          fullName: 'Admin facture',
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
      const store = await prisma.store.create({ data: { code: 'AUTO-' + suffix, name: 'Magasin auto' } });
      await prisma.userStoreAccess.create({ data: { userId: admin.id, storeId: store.id } });
      const product = await prisma.product.create({
        data: {
          sku: 'AUTO-' + suffix,
          name: 'Article auto',
          isSolarPlant: true,
          prices: { create: { salePrice: '100.00' } },
        },
      });
      await prisma.storeStock.create({
        data: { storeId: store.id, productId: product.id, quantity: '10.000' },
      });
      const customer = await prisma.customer.create({
        data: { name: 'Client auto ' + suffix, phone: '+221771234568' },
      });
      const proformas = new ProformasService(new PrismaProformasRepository(prisma));
      const payments = new PrismaPaymentsRepository(prisma);
      const orders = new PrismaOrdersRepository(prisma);
      const records = new SalesRecordsService(
        prisma,
        new SalesDocumentsService(new PrismaSalesDocumentsRepository(prisma), new SalesPdfRenderer()),
      );
      const line = {
        productId: product.id,
        storeId: store.id,
        quantity: 1,
        unitPrice: 100,
        discount: 0,
        taxRate: 18,
      };
      const quote = async (n: string) => {
        await proformas.create({ number: 'PF-' + n, customerId: customer.id, lines: [line] }, admin.id);
        return prisma.proforma.findUniqueOrThrow({ where: { number: 'PF-' + n } });
      };
      const invoicesOf = (orderId: string) => prisma.invoice.findMany({ where: { orderId } });
      const full = await quote(suffix.slice(0, 4) + 'A');
      const paid = (await orders.validate(full.id, admin.id, { mode: 'FULL', method: 'CASH' })) as {
        id: string;
      };
      const [invoice, ...others] = await invoicesOf(paid.id);
      expect(others).toEqual([]);
      expect(invoice.status).toBe('ISSUED');
      expect(invoice.number.startsWith('FAC-')).toBe(true);
      expect(invoice.totalTtc.toFixed(2)).toBe('118.00');
      await records.ticketIfPaid(paid.id, admin.id);
      expect(await prisma.archivedSalesPdf.count({ where: { sourceId: invoice.id } })).toBe(1);
      const split = await quote(suffix.slice(0, 4) + 'B');
      const partial = (await orders.validate(split.id, admin.id, {
        mode: 'PARTIAL',
        method: 'CASH',
        amount: '50.00',
      })) as { id: string };
      expect(await invoicesOf(partial.id)).toEqual([]);
      await payments.record(partial.id, admin.id, {
        amount: '68.00',
        method: 'CASH',
        idempotencyKey: randomUUID(),
      });
      expect((await invoicesOf(partial.id)).map((item) => item.status)).toEqual(['ISSUED']);
    } finally {
      await prisma.$disconnect();
    }
  });
});

integration('Retour client PostgreSQL', () => {
  it('émet l’avoir, remet en stock, rembourse la caisse et se comptabilise', async () => {
    assertLocalIntegrationDatabase(process.env);
    const prisma = new PrismaService();
    const suffix = randomUUID().replaceAll('-', '').slice(0, 5).toUpperCase();
    try {
      const admin = await prisma.user.create({
        data: {
          email: suffix + '-return@example.test',
          fullName: 'Admin retour',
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
      const store = await prisma.store.create({ data: { code: 'RET-' + suffix, name: 'Magasin retour' } });
      await prisma.userStoreAccess.create({ data: { userId: admin.id, storeId: store.id } });
      const product = await prisma.product.create({
        data: {
          sku: 'RET-' + suffix,
          name: 'Article rendu',
          isSolarPlant: true,
          prices: { create: { salePrice: '100.00' } },
        },
      });
      const key = { storeId_productId: { storeId: store.id, productId: product.id } };
      await prisma.storeStock.create({
        data: { storeId: store.id, productId: product.id, quantity: '10.000' },
      });
      const customer = await prisma.customer.create({
        data: { name: 'Client retour ' + suffix, phone: '+221771234569' },
      });
      const treasury = new TreasuryRepository(prisma);
      const register = await treasury.create(store.id, 'Caisse retour ' + suffix, admin.id);
      const session = await treasury.open((register as { id: string }).id, '0', admin.id);
      const proformas = new ProformasService(new PrismaProformasRepository(prisma));
      const orders = new PrismaOrdersRepository(prisma);
      const deliveries = new PrismaDeliveriesRepository(prisma);
      const payments = new PaymentsService(new PrismaPaymentsRepository(prisma));
      const credits = new PrismaCreditNotesRepository(prisma);
      await proformas.create(
        {
          number: 'PF-' + suffix,
          customerId: customer.id,
          lines: [
            {
              productId: product.id,
              storeId: store.id,
              quantity: 3,
              unitPrice: 100,
              discount: 0,
              taxRate: 18,
            },
          ],
        },
        admin.id,
      );
      const quote = await prisma.proforma.findUniqueOrThrow({ where: { number: 'PF-' + suffix } });
      const order = (await orders.validate(quote.id, admin.id, { mode: 'FULL', method: 'CASH' })) as {
        id: string;
      };
      const invoice = await prisma.invoice.findFirstOrThrow({
        where: { orderId: order.id },
        include: { lines: true },
      });
      const request = (quantity: string) => ({
        operationKey: randomUUID(),
        reason: 'Article défectueux rendu',
        lines: [{ invoiceLineId: invoice.lines[0].id, quantity }],
        restock: true,
        refundMethod: 'CASH' as const,
      });
      // Rien n’est livré : rien ne peut revenir.
      await expect(credits.customerReturn(invoice.id, admin.id, request('1'))).rejects.toThrow('livrée');
      const note = await deliveries.create(order.id, admin.id, {
        operationKey: randomUUID(),
        lines: [{ storeId: store.id, productId: product.id, quantity: '3' }],
      });
      await deliveries.confirm(order.id, note.id, admin.id);
      const stockBefore = (await prisma.storeStock.findUniqueOrThrow({ where: key })).quantity;
      const first = request('1');
      const result = await credits.customerReturn(invoice.id, admin.id, first);
      expect(result).toMatchObject({ amount: '118.00', refunded: '118.00', refundMethod: 'CASH' });
      expect(await credits.customerReturn(invoice.id, admin.id, first)).toEqual(result);
      expect(
        (await prisma.storeStock.findUniqueOrThrow({ where: key })).quantity.minus(stockBefore).toFixed(0),
      ).toBe('1');
      expect(await payments.summary(order.id, admin.id)).toMatchObject({
        paid: '236.00',
        credited: '118.00',
        remaining: '0.00',
        netPaymentStatus: 'PAID',
        consistent: true,
      });
      const drawer = await prisma.cashMovement.aggregate({
        where: { sessionId: (session as { id: string }).id },
        _sum: { amount: true },
      });
      expect(drawer._sum.amount?.toFixed(2)).toBe('236.00');
      const paymentId = (await prisma.payment.findFirstOrThrow({ where: { orderId: order.id } })).id;
      await expect(
        payments.reverse(order.id, paymentId, admin.id, 'Annulation après retour'),
      ).rejects.toThrow('remboursée');
      await expect(credits.customerReturn(invoice.id, admin.id, request('3'))).rejects.toThrow('Quantité');
      const pending = await prisma.$queryRaw<{ type: string }[]>`
        SELECT s.type FROM "LedgerPendingSource" s WHERE s.id IN (SELECT id FROM "CustomerRefund" WHERE "orderId" = ${order.id}::uuid)`;
      expect(pending.map((row) => row.type)).toEqual(['CUSTOMER_REFUND']);
      // Le mouvement de caisse du remboursement ne se comptabilise pas une seconde fois.
      const movements = await prisma.$queryRaw<{ id: string }[]>`
        SELECT s.id FROM "LedgerPendingSource" s WHERE s.type = 'CASH_MOVEMENT'
          AND s.id IN (SELECT "cashMovementId" FROM "CustomerRefund")`;
      expect(movements).toEqual([]);
    } finally {
      await prisma.$disconnect();
    }
  });
});
