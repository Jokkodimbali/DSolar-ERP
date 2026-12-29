import { randomUUID } from 'node:crypto';
import { ForbiddenException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { assertLocalIntegrationDatabase } from '../../../infrastructure/prisma/local-integration-database';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { writeLedgerEntry } from '../../accounting/infrastructure/ledger-entry-writer';
import { ensurePeriodForYear } from '../../accounting/infrastructure/ledger-periods';
import { buildSourcePosting } from '../../accounting/infrastructure/source-posting';
import { PrismaProductRepository } from '../../products/infrastructure/prisma-product.repository';
import { ProformasService } from '../application/proformas.service';
import { INSTALLATION_PRODUCT_ID } from '../domain/installation';
import { PrismaCreditNotesRepository } from './prisma-credit-notes.repository';
import { PrismaDeliveriesRepository } from './prisma-deliveries.repository';
import { PrismaInvoicesRepository } from './prisma-invoices.repository';
import { PrismaOrdersRepository } from './prisma-orders.repository';
import { PrismaProformasRepository } from './prisma-proformas.repository';

const ROLLBACK = new Error('annulation volontaire');

async function inRolledBackTransaction(
  prisma: PrismaService,
  work: (tx: Prisma.TransactionClient) => Promise<void>,
) {
  await expect(
    prisma.$transaction(async (tx) => {
      await work(tx);
      throw ROLLBACK;
    }),
  ).rejects.toBe(ROLLBACK);
}

const integration = process.env.TREASURY_INTEGRATION === '1' ? describe : describe.skip;

integration('Installation saisie par l’administrateur', () => {
  it('suit le devis jusqu’à la comptabilité sans toucher au stock', async () => {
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
          email: suffix + '-admin@example.test',
          fullName: 'Admin CI',
          passwordHash: 'test',
          roles: { create: { roleId: adminRole.id } },
        },
      });
      const seller = await prisma.user.create({
        data: {
          email: suffix + '-seller@example.test',
          fullName: 'Commercial CI',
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
      const store = await prisma.store.create({ data: { code: 'INST-' + suffix, name: 'Magasin CI' } });
      await prisma.userStoreAccess.create({ data: { userId: seller.id, storeId: store.id } });
      const product = await prisma.product.create({
        data: { sku: 'INST-' + suffix, name: 'Panneau CI', prices: { create: { salePrice: '100.00' } } },
      });
      await prisma.storeStock.create({ data: { storeId: store.id, productId: product.id, quantity: '5' } });
      // L’article « Installation » n’est pas un produit du catalogue.
      const catalogue = new PrismaProductRepository(prisma);
      expect((await catalogue.list()).map((item) => item.id)).not.toContain(INSTALLATION_PRODUCT_ID);
      expect((await catalogue.search({ search: 'Installation' })).items).toHaveLength(0);
      const customer = await prisma.customer.create({
        data: { name: 'Client ' + suffix, commercialId: seller.id },
      });

      const proformas = new ProformasService(new PrismaProformasRepository(prisma));
      const goods = {
        productId: product.id,
        storeId: store.id,
        quantity: 2,
        unitPrice: 100,
        discount: 0,
        taxRate: 18,
      };
      const input = { customerId: customer.id, lines: [goods] };

      await expect(proformas.create({ ...input, installation: 50 }, seller.id)).rejects.toThrow(
        ForbiddenException,
      );
      // La ligne d’installation ne peut pas être glissée parmi les produits.
      await expect(
        proformas.create(
          { ...input, lines: [goods, { ...goods, productId: INSTALLATION_PRODUCT_ID, quantity: 1 }] },
          seller.id,
        ),
      ).rejects.toThrow('installation');

      const draft = (await proformas.create(input, seller.id)) as { id: string };
      await proformas.update(draft.id, { ...input, installation: 1000 }, admin.id);
      // Le commercial modifie ensuite les quantités : le montant de l’admin reste.
      await proformas.update(draft.id, input, seller.id);
      await expect(proformas.update(draft.id, { ...input, installation: 0 }, seller.id)).rejects.toThrow(
        ForbiddenException,
      );
      const saved = await prisma.proforma.findUniqueOrThrow({
        where: { id: draft.id },
        include: { lines: true },
      });
      expect(saved.total.toFixed(2)).toBe('1236.00');
      expect(saved.lines).toHaveLength(2);

      await proformas.issue(draft.id, seller.id);
      await proformas.accept(draft.id, seller.id);
      const orders = new PrismaOrdersRepository(prisma);
      const order = (await orders.convert(draft.id, seller.id)) as { id: string };
      await orders.confirm(order.id, seller.id);

      const deliveries = new PrismaDeliveriesRepository(prisma);
      const progress = await deliveries.progress(order.id, seller.id);
      expect(progress.lines.map((line) => line.productId)).toEqual([product.id]);
      const note = await deliveries.create(order.id, seller.id, {
        lines: [{ storeId: store.id, productId: product.id, quantity: '2' }],
      });
      await deliveries.confirm(order.id, note.id, seller.id);
      expect((await prisma.salesOrder.findUniqueOrThrow({ where: { id: order.id } })).status).toBe(
        'DELIVERED',
      );
      expect(await prisma.storeStock.count({ where: { productId: INSTALLATION_PRODUCT_ID } })).toBe(0);

      const invoices = new PrismaInvoicesRepository(prisma);
      const invoice = (await invoices.createFromOrder(order.id, seller.id)) as { id: string };
      await invoices.issue(invoice.id, seller.id);

      // Les avoirs : l’installation seule, puis les marchandises.
      const lineOf = (productId: string) =>
        prisma.invoiceLine.findFirstOrThrow({ where: { invoiceId: invoice.id, productId } });
      const credits = new PrismaCreditNotesRepository(prisma);
      const credit = await credits.issue(invoice.id, admin.id, '1000.00', 'Installation non réalisée', [
        { invoiceLineId: (await lineOf(INSTALLATION_PRODUCT_ID)).id, netAmount: '1000.00' },
      ]);
      const rest = await credits.issue(invoice.id, admin.id, '236.00', 'Retour des marchandises', [
        { invoiceLineId: (await lineOf(product.id)).id, netAmount: '200.00' },
      ]);

      // Comptabilité dans une transaction annulée : aucune période ni écriture n’est laissée
      // aux autres tests, qui partent d’un référentiel vierge.
      await inRolledBackTransaction(prisma, async (tx) => {
        const ids: Record<string, string> = {};
        for (const code of ['411000', '701000', '706000', '443100'])
          ids[code] = (
            await tx.ledgerAccount.upsert({ where: { code }, create: { code, name: code }, update: {} })
          ).id;
        const codes = new Map(Object.entries(ids).map(([code, id]) => [id, code]));
        const journal = await tx.ledgerJournal.create({
          data: { code: 'VI-' + suffix, name: 'Ventes CI' },
        });
        const rule = {
          journalId: journal.id,
          debitAccountId: ids['411000'],
          creditAccountId: ids['701000'],
          taxAccountId: ids['443100'],
        };
        await tx.ledgerPostingRule.upsert({
          where: { key: 'INVOICE' },
          create: { key: 'INVOICE', ...rule },
          update: rule,
        });
        await ensurePeriodForYear(tx, admin.id, new Date().getUTCFullYear());
        const book = async (type: 'INVOICE' | 'CREDIT_NOTE', id: string) => {
          const posting = await buildSourcePosting(tx, type, id);
          const date = posting.date.toISOString().slice(0, 10);
          const period = await tx.ledgerPeriod.findFirstOrThrow({
            where: { startsAt: { lte: new Date(date) }, endsAt: { gte: new Date(date) } },
          });
          await writeLedgerEntry(
            tx,
            {
              journalId: posting.journalId,
              periodId: period.id,
              date,
              description: posting.description,
              operationKey: randomUUID(),
              lines: posting.lines,
            },
            admin.id,
            undefined,
            { sourceType: type, sourceId: id },
          );
          return Object.fromEntries(
            posting.lines.map((line) => [
              codes.get(line.accountId),
              Number(line.debit) - Number(line.credit),
            ]),
          );
        };
        expect(await book('INVOICE', invoice.id)).toEqual({
          '411000': 1236,
          '701000': -200,
          '706000': -1000,
          '443100': -36,
        });
        expect(await book('CREDIT_NOTE', credit.id)).toEqual({
          '706000': 1000,
          '411000': -1000,
        });
        expect(await book('CREDIT_NOTE', rest.id)).toEqual({
          '701000': 200,
          '443100': 36,
          '411000': -236,
        });
      });
    } finally {
      // Base de test partagée : le test comptable attend un référentiel sans règle.
      await prisma.$disconnect();
    }
  }, 60000);
});
