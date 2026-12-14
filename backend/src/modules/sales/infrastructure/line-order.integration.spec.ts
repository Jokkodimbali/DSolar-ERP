import { randomUUID } from 'node:crypto';
import { assertLocalIntegrationDatabase } from '../../../infrastructure/prisma/local-integration-database';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { ProformasService } from '../application/proformas.service';
import { INSTALLATION_PRODUCT_ID } from '../domain/installation';
import { PrismaDeliveriesRepository } from './prisma-deliveries.repository';
import { PrismaInvoicesRepository } from './prisma-invoices.repository';
import { PrismaOrdersRepository } from './prisma-orders.repository';
import { PrismaProformasRepository } from './prisma-proformas.repository';
import { PrismaSalesDocumentsRepository } from './prisma-sales-documents.repository';

const integration = process.env.TREASURY_INTEGRATION === '1' ? describe : describe.skip;
type Lines = { lines: { productId: string }[] };

integration('Ordre des lignes d’une vente', () => {
  it('reste celui de la saisie, du devis à la facture', async () => {
    assertLocalIntegrationDatabase(process.env);
    const prisma = new PrismaService();
    const suffix = randomUUID().replaceAll('-', '').slice(0, 5).toUpperCase();
    try {
      const adminRole = await prisma.role.upsert({
        where: { code: 'ADMIN' },
        create: { code: 'ADMIN', name: 'Administrateur' },
        update: {},
      });
      const admin = await prisma.user.create({
        data: {
          email: suffix + '-ordre@example.test',
          fullName: 'Admin CI',
          passwordHash: 'test',
          roles: { create: { roleId: adminRole.id } },
        },
      });
      const store = await prisma.store.create({ data: { code: 'ORD-' + suffix, name: 'Magasin CI' } });
      await prisma.userStoreAccess.create({ data: { userId: admin.id, storeId: store.id } });
      // Douze lignes : un ordre rendu au hasard ne peut pas passer par chance.
      const names = Array.from({ length: 12 }, (_, index) => 'Article ' + String(index + 1).padStart(2, '0'));
      const products: string[] = [];
      for (const [index, name] of names.entries()) {
        const product = await prisma.product.create({
          data: { sku: `ORD-${suffix}-${index}`, name, prices: { create: { salePrice: '100.00' } } },
        });
        await prisma.storeStock.create({
          data: { storeId: store.id, productId: product.id, quantity: '5' },
        });
        products.push(product.id);
      }
      const customer = await prisma.customer.create({ data: { name: 'Client ' + suffix } });
      const goods = (ids: string[]) =>
        ids.map((productId) => ({
          productId,
          storeId: store.id,
          quantity: 1,
          unitPrice: 100,
          discount: 0,
          taxRate: 18,
        }));
      const ids = (document: unknown) => (document as Lines).lines.map((line) => line.productId);

      const quotes = new PrismaProformasRepository(prisma);
      const proformas = new ProformasService(quotes);
      const draft = (await proformas.create(
        { customerId: customer.id, lines: goods(products) },
        admin.id,
      )) as { id: string };
      expect(ids(await quotes.find(draft.id, admin.id))).toEqual(products);

      // Une modification reprend le nouvel ordre ; l’installation reste en dernier.
      const sold = [...products].reverse();
      await proformas.update(
        draft.id,
        { customerId: customer.id, lines: goods(sold), installation: 1000 },
        admin.id,
      );
      const expected = [...sold, INSTALLATION_PRODUCT_ID];
      expect(ids(await quotes.find(draft.id, admin.id))).toEqual(expected);

      await proformas.issue(draft.id, admin.id);
      await proformas.accept(draft.id, admin.id);
      const orders = new PrismaOrdersRepository(prisma);
      const order = (await orders.convert(draft.id, admin.id)) as { id: string };
      await orders.confirm(order.id, admin.id);
      expect(ids(await orders.find(order.id, admin.id))).toEqual(expected);

      const deliveries = new PrismaDeliveriesRepository(prisma);
      expect(ids(await deliveries.progress(order.id, admin.id))).toEqual(sold);
      await deliveries.create(order.id, admin.id, {
        lines: sold.map((productId) => ({ storeId: store.id, productId, quantity: '1' })),
      });

      const invoices = new PrismaInvoicesRepository(prisma);
      const invoice = (await invoices.createFromOrder(order.id, admin.id)) as { id: string };
      await invoices.issue(invoice.id, admin.id);
      expect(ids(await invoices.find(invoice.id, admin.id))).toEqual(expected);

      // Et sur le PDF.
      const documents = new PrismaSalesDocumentsRepository(prisma);
      const printed = async (kind: 'PROFORMA' | 'INVOICE', id: string) => {
        const document = await documents.find(kind, id, admin.id);
        return document && 'lines' in document ? document.lines.map((line) => line.name) : [];
      };
      const printedNames = [...[...names].reverse(), 'Installation'];
      expect(await printed('PROFORMA', draft.id)).toEqual(printedNames);
      expect(await printed('INVOICE', invoice.id)).toEqual(printedNames);
    } finally {
      await prisma.$disconnect();
    }
  }, 60_000);
});
