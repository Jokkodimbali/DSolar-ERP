import 'reflect-metadata';
import { createHash, randomInt } from 'node:crypto';
import { INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Prisma } from '@prisma/client';
import { AppModule } from '../app.module';
import { PrismaService } from '../infrastructure/prisma/prisma.service';
import { ACCOUNTING, AccountingPort } from '../modules/accounting/application/accounting.port';
import { ExpensesService } from '../modules/expenses/application/expenses.service';
import { UserManagementService } from '../modules/identity/application/user-management.service';
import { InventoryService } from '../modules/inventory/application/inventory.service';
import { TransfersService } from '../modules/inventory/application/transfers.service';
import { NotificationsService } from '../modules/notifications/application/notifications.service';
import { GoodsReceiptsService } from '../modules/procurement/application/goods-receipts.service';
import { PurchaseOrdersService } from '../modules/procurement/application/purchase-orders.service';
import { SupplierInvoicesService } from '../modules/procurement/application/supplier-invoices.service';
import { SupplierPaymentsService } from '../modules/procurement/application/supplier-payments.service';
import { SuppliersService } from '../modules/procurement/application/suppliers.service';
import { CatalogueService } from '../modules/products/application/catalogue.service';
import { ProductsService } from '../modules/products/application/products.service';
import { PRODUCT_FAMILY_ROOT_CODES } from '../modules/products/domain/product-family';
import { CommercialWorkspaceService } from '../modules/sales/application/commercial-workspace.service';
import { CreditNotesService } from '../modules/sales/application/credit-notes.service';
import { CustomersService } from '../modules/sales/application/customers.service';
import { DeliveriesService } from '../modules/sales/application/deliveries.service';
import { InvoicesService } from '../modules/sales/application/invoices.service';
import { OrdersService } from '../modules/sales/application/orders.service';
import { PaymentsService } from '../modules/sales/application/payments.service';
import { ProformasService } from '../modules/sales/application/proformas.service';
import { SupplierReturnsService } from '../modules/supplier-returns/application/supplier-returns.service';
import { TreasuryService } from '../modules/treasury/application/treasury.service';
import { followClock, installClock, setClock } from './business-demo/clock';
import { DEMO_PRODUCTS, DemoFamily, DemoProduct, PREFIXES } from './business-demo/products';
import * as demo from './business-demo/scenario';

/*
 * Remplit une base de développement avec trois mois d’activité, en passant par les services de l’application :
 * stocks, factures, tickets, caisse et comptabilité suivent les mêmes règles que les écrans.
 * Relançable : chaque étape faite est notée dans « IdempotencyKey » et n’est pas refaite.
 */
const EMPLOYEES = [
  { fullName: 'Employé 1', email: 'employe1@dsolar.sn' },
  { fullName: 'Employé 2', email: 'employe2@dsolar.sn' },
];
const DAY = 86_400_000;
type Saved = { id: string };
type Step = { at: number; name: string; run: () => Promise<unknown> };

function assertDevelopmentDatabase(): void {
  if (process.env.NODE_ENV !== 'development' || process.env.DB_REQUIRE_RESTRICTED_ROLE === 'true')
    throw new Error('Remplissage refusé : réservé à NODE_ENV=development.');
  for (const value of [process.env.DATABASE_URL, process.env.DIRECT_URL]) {
    const { hostname, pathname } = new URL(value ?? 'postgresql://absente/');
    const local =
      ['localhost', '127.0.0.1'].includes(hostname) && ['/dsolar_dev', '/dsolar_erp'].includes(pathname);
    const development =
      /^ep-spring-base-be9h3hza(-pooler)?\.c-9\.us-east-2\.aws\.neon\.tech$/.test(hostname) &&
      pathname === '/dsolar_erp';
    if (!local && !development)
      throw new Error('Remplissage refusé : seule la base de développement DSolar est autorisée.');
  }
}

/** Mot de passe lisible au téléphone et impossible à deviner. */
function newPassword(): string {
  const words =
    'baobab,lagune,tambour,mangue,pirogue,savane,orage,velours,cactus,falaise,girafe,horizon,jasmin,koala,lanterne,marbre,nuage,olive,papaye,quartz,rivage,safran,tortue,vallon,wagon,zebre,ancre,boussole,corail,dune,ecluse,fougere,galet,hamac,iris,jardin,kiwi,losange,moulin,neige,opale,plume,racine,sable,trefle,usine,vanille,yaourt,argile,bougie,cerise,digue,etoile,flamme,goyave,harpe,indigo,jument,kayak,liane,menthe,nacre,ocean,pelican'.split(
      ',',
    );
  const word = () => words[randomInt(words.length)];
  const first = word();
  return `${first[0].toUpperCase()}${first.slice(1)}-${word()}-${word()}-${word()}-${randomInt(100, 1000)}`;
}

/** PDF d’une page, valide et sans dépendance, joint aux factures fournisseurs. */
function invoicePdf(title: string): Buffer {
  const text = title.normalize('NFD').replace(/[^\x20-\x7e]|[()\\]/g, '');
  const stream = `BT /F1 16 Tf 60 760 Td (${text}) Tj ET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let body = '%PDF-1.4\n';
  const offsets = objects.map((object, index) => {
    const offset = body.length;
    body += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return String(offset).padStart(10, '0') + ' 00000 n \n';
  });
  const start = body.length;
  body += `xref\n0 6\n0000000000 65535 f \n${offsets.join('')}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`;
  return Buffer.from(body, 'latin1');
}

const hash = (value: string) =>
  createHash('sha256')
    .update('dsolar-business-demo:' + value)
    .digest('hex');
function uuid(value: string): string {
  const hex = hash(value);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

async function seed(app: INestApplicationContext): Promise<void> {
  const prisma = app.get(PrismaService);
  followClock(prisma);

  /** Exécute une étape une seule fois et rend son résultat enregistré les fois suivantes. */
  async function once<T>(name: string, run: () => Promise<unknown>): Promise<T> {
    const key = 'demo:' + name;
    const done = await prisma.idempotencyKey.findUnique({ where: { key } });
    if (done) return (done.response as { value: T }).value;
    const value = JSON.parse(JSON.stringify((await run()) ?? null)) as T;
    await prisma.idempotencyKey.create({
      data: { key, operation: 'DEMO_SEED', response: { value } as Prisma.InputJsonValue },
    });
    return value;
  }
  const result = async <T>(name: string) =>
    once<T>(name, () => Promise.reject(new Error('Étape absente : ' + name)));

  const midnight = Math.floor(Date.now() / DAY) * DAY;
  /** Instant ouvré : un dimanche est ramené au samedi. */
  const at = (day: number, hour: number) => {
    if (!day) return midnight + DAY + hour;
    const date = new Date(midnight - day * DAY + hour * 3_600_000);
    return date.getTime() - (date.getUTCDay() === 0 ? DAY : 0);
  };
  const dateIn = (days: number, from = midnight) => new Date(from + days * DAY).toISOString().slice(0, 10);

  const admin = await prisma.user.findFirst({
    where: { status: 'ACTIVE', roles: { some: { role: { code: 'ADMIN' } } } },
    orderBy: { createdAt: 'asc' },
  });
  const stores = await prisma.store.findMany({
    where: { status: 'ACTIVE' },
    orderBy: { code: 'asc' },
    take: 2,
  });
  const tax = await prisma.taxRegime.findFirst({
    where: { rate: 18, validTo: null },
    orderBy: { code: 'desc' },
  });
  if (!admin || stores.length < 2 || !tax)
    throw new Error('Il faut un administrateur, deux magasins actifs et un régime de TVA à 18 %.');
  const adminId = admin.id;

  // Comptes
  setClock(new Date(at(89, 9)));
  const employees: string[] = [];
  for (const employee of EMPLOYEES) {
    const existing = await prisma.user.findUnique({ where: { email: employee.email } });
    if (existing) {
      employees.push(existing.id);
      continue;
    }
    const password = newPassword();
    const created = await app
      .get(UserManagementService)
      .create({ ...employee, password, roleCodes: ['COMMERCIAL'], storeIds: [] }, adminId);
    employees.push(created.id);
    process.stdout.write(`Compte créé : ${employee.fullName} — ${employee.email} — ${password}\n`);
  }

  // Catalogue : sections agricole, plomberie et électricité uniquement
  const catalogue = app.get(CatalogueService);
  const productsService = app.get(ProductsService);
  const products = new Map<string, DemoProduct & { id: string; family: DemoFamily }>();
  for (const family of Object.keys(DEMO_PRODUCTS) as DemoFamily[]) {
    const root = await prisma.category.findUniqueOrThrow({
      where: { code: PRODUCT_FAMILY_ROOT_CODES[family] },
    });
    for (const item of DEMO_PRODUCTS[family]) {
      const category =
        (await prisma.category.findFirst({ where: { name: item.category, parentId: root.id } })) ??
        ((await catalogue.createCategory({
          code: 'CAT-' + hash(item.category).slice(0, 8).toUpperCase(),
          name: item.category,
          parentId: root.id,
        })) as Saved);
      const brand =
        (await prisma.brand.findUnique({ where: { name: item.brand } })) ??
        ((await catalogue.createBrand({ name: item.brand })) as Saved);
      const saved = await once<Saved>('product:' + item.key, async () => {
        const created = (await productsService.create({
          name: item.name,
          unit: item.unit,
          categoryId: category.id,
          brandId: brand.id,
          taxRegimeId: tax.id,
          attributes: Object.fromEntries(
            Object.entries(item.attributes).map(([key, value]) => [PREFIXES[family] + key, value]),
          ),
          initialPurchasePrice: String(item.purchase),
          initialSalePrice: String(item.sale),
        })) as Saved;
        return { id: created.id };
      });
      products.set(item.key, { ...item, family, id: saved.id });
    }
  }
  const lines = (list: string[]) =>
    list.map((entry) => {
      const [key, quantity] = entry.split(':');
      const item = products.get(key);
      if (!item) throw new Error('Produit inconnu : ' + key);
      return { item, quantity: Number(quantity) };
    });

  const suppliers: string[] = [];
  for (const [index, [name, taxId, address]] of demo.SUPPLIERS.entries())
    suppliers.push(
      (
        await once<Saved>('supplier:' + index, () =>
          app.get(SuppliersService).create(
            {
              name,
              taxId,
              address,
              phone: `+221 33 000 00 ${String(index + 1).padStart(2, '0')}`,
              email: `fournisseur${index + 1}@demo.example`,
            },
            adminId,
          ),
        )
      ).id,
    );
  const seller = (customer: number) => employees[customer < 8 ? 0 : 1];
  const customers: string[] = [];
  for (const [index, [name, address, company]] of demo.CUSTOMERS.entries()) {
    setClock(new Date(at(88 - (index % 8), 10)));
    const number = String(index + 1).padStart(2, '0');
    customers.push(
      (
        await once<Saved>('customer:' + index, () =>
          app.get(CustomersService).create(
            {
              name,
              address,
              phone: `+221 77 000 00 ${number}`,
              email: `client${number}@demo.example`,
              ...(company ? { taxId: 'DEMO-CLT-' + number } : {}),
            },
            seller(index),
          ),
        )
      ).id,
    );
  }

  const steps: Step[] = [];
  const plan = (day: number, hour: number, name: string, run: () => Promise<unknown>) =>
    steps.push({ at: at(day, hour), name, run });
  const session = async (store: number) => {
    const open = await prisma.cashSession.findFirst({
      where: { closedAt: null, register: { storeId: stores[store].id } },
      orderBy: { openedAt: 'asc' },
    });
    if (open) return open.id;
    const treasury = app.get(TreasuryService);
    const register =
      (await prisma.cashRegister.findFirst({ where: { storeId: stores[store].id } })) ??
      ((await treasury.create(stores[store].id, 'Caisse ' + stores[store].name, adminId)) as Saved);
    const last = await prisma.cashSession.findFirst({
      where: { registerId: register.id },
      orderBy: { closedAt: 'desc' },
    });
    return ((await treasury.open(register.id, last?.counted?.toFixed(2) ?? '50000', adminId)) as Saved).id;
  };

  // Achats : commande, réception par magasin, facture, règlements
  for (const purchase of demo.PURCHASES) {
    const name = 'purchase:' + purchase.number;
    const orders = app.get(PurchaseOrdersService);
    const receipts = app.get(GoodsReceiptsService);
    const { source } = purchase;
    const wanted =
      'lines' in source
        ? lines(source.lines).map(({ item, quantity }) => ({
            item,
            perStore: (purchase.received?.[0] === undefined && purchase.received
              ? [0, quantity]
              : [quantity, 0]) as [number, number],
          }))
        : [...products.values()]
            .filter(
              (item) =>
                item.family === source.family &&
                (!source.only || source.only.includes(item.category)) &&
                !source.except?.includes(item.category),
            )
            .map((item) => ({ item, perStore: item.stock }));
    const total = wanted.reduce(
      (sum, row) => sum + (row.perStore[0] + row.perStore[1]) * row.item.purchase,
      0,
    );
    plan(purchase.day, 9, name, async () => {
      const number = 'BC-DEMO-' + purchase.number;
      const order =
        (await prisma.purchaseOrder.findUnique({ where: { number } })) ??
        ((await orders.create(
          {
            number,
            supplierId: suppliers[purchase.supplier],
            lines: wanted.map(({ item, perStore }) => ({
              productId: item.id,
              quantity: perStore[0] + perStore[1],
              unitCost: item.purchase,
            })),
          },
          adminId,
        )) as Saved & { status: string });
      // Une étape coupée entre la création et la confirmation reprend où elle s’est arrêtée.
      if (order.status !== 'DRAFT') return { id: order.id };
      if (purchase.state === 'CANCELLED') await orders.cancel(order.id, adminId);
      else if (purchase.state !== 'DRAFT') await orders.confirm(order.id, adminId);
      return { id: order.id };
    });
    purchase.received?.forEach((day, store) => {
      if (day === undefined) return;
      plan(day, 10, `${name}:receipt:${store}`, async () => {
        const number = `BR-DEMO-${purchase.number}-${store + 1}`;
        const receipt =
          (await prisma.goodsReceipt.findUnique({ where: { number } })) ??
          ((await receipts.create(
            {
              number,
              purchaseOrderId: (await result<Saved>(name)).id,
              storeId: stores[store].id,
              lines: wanted
                .filter((row) => row.perStore[store] > 0)
                .map(({ item, perStore }) => ({
                  productId: item.id,
                  quantity: perStore[store],
                  unitCost: item.purchase,
                })),
            },
            adminId,
          )) as Saved & { status: string });
        if (receipt.status === 'DRAFT') await receipts.confirm(receipt.id, adminId);
        return { id: receipt.id };
      });
    });
    const arrival = Math.min(...(purchase.received ?? []).filter((day): day is number => day !== undefined));
    if (!Number.isFinite(arrival)) continue;
    const taxAmount = Math.round(total * 0.18);
    plan(arrival, 12, name + ':invoice', async () => {
      const reference = 'FF-DEMO-' + purchase.number;
      const file = invoicePdf(
        `Facture ${reference} - ${total + taxAmount} FCFA TTC - document de demonstration`,
      );
      const invoice = await app.get(SupplierInvoicesService).upload(
        suppliers[purchase.supplier],
        adminId,
        {
          reference,
          issuedAt: new Date().toISOString().slice(0, 10),
          amount: String(total + taxAmount),
          amountHt: String(total),
          taxAmount: String(taxAmount),
          taxDeductible: 'true',
        } as Parameters<SupplierInvoicesService['upload']>[2],
        {
          originalname: reference + '.pdf',
          mimetype: 'application/pdf',
          size: file.length,
          buffer: file,
        } as Parameters<SupplierInvoicesService['upload']>[3],
      );
      return { id: invoice.id };
    });
    purchase.payments?.forEach(([share, day, method], index) =>
      plan(day, 11, `${name}:payment:${index}`, async () => {
        await app.get(SupplierPaymentsService).pay(
          suppliers[purchase.supplier],
          (await result<Saved>(name + ':invoice')).id,
          {
            amount: String(Math.round((total + taxAmount) * share)),
            method,
            reference: `${method === 'CHEQUE' ? 'CHQ' : 'VIR'}-DEMO-${purchase.number}${index + 1}`,
            operationKey: uuid(`${name}:payment:${index}`),
          },
          adminId,
        );
      }),
    );
  }
  plan(76, 14, 'supplier-return', async () => {
    const returns = app.get(SupplierReturnsService);
    const receipt = await result<Saved>('purchase:03:receipt:0');
    const line = await prisma.goodsReceiptLine.findFirstOrThrow({
      where: { receiptId: receipt.id, productId: products.get('projecteur-50')!.id },
    });
    const created = (await returns.create(
      {
        receiptId: receipt.id,
        operationKey: uuid('supplier-return'),
        reason: 'Projecteurs reçus avec le verre cassé',
        lines: [{ receiptLineId: line.id, quantity: '2' }],
      } as Parameters<SupplierReturnsService['create']>[0],
      adminId,
    )) as Saved;
    await returns.confirm(created.id, adminId);
    await returns.credit(created.id, 'AVF-DEMO-01', adminId, String(Math.round(2 * 9800 * 0.18)));
  });

  // Ventes
  for (const [index, sale] of demo.SALES.entries()) {
    const name = 'sale:' + index;
    const actor = sale.discounts ? adminId : seller(sale.customer);
    const sold = lines(sale.lines);
    const storeId = stores[sale.store].id;
    const hour = 9 + (index % 5);
    const proformas = app.get(ProformasService);
    const { outcome } = sale;
    const number =
      'PF-' +
      BigInt('0x' + hash(name).slice(0, 12))
        .toString(36)
        .toUpperCase()
        .slice(0, 5);
    const validity = 'quote' in outcome && outcome.quote === 'EXPIRED' ? 10 : 30;
    plan(sale.day, hour, name, async () => {
      const quote =
        (await prisma.proforma.findUnique({ where: { number } })) ??
        ((await proformas.create(
          {
            number,
            customerId: customers[sale.customer],
            expiresAt: dateIn(validity, Date.now()),
            lines: sold.map(({ item, quantity }) => ({
              productId: item.id,
              storeId,
              quantity,
              unitPrice: item.sale,
              discount: sale.discounts?.[item.key] ?? 0,
              taxRate: 18,
            })),
          },
          actor,
        )) as Saved);
      if ('quote' in outcome) {
        if (outcome.quote !== 'DRAFT') await proformas.issue(quote.id, actor);
        return { id: quote.id };
      }
      const existing = await prisma.salesOrder.findFirst({ where: { proformaId: quote.id } });
      if (existing) return { id: existing.id };
      const { total } = await prisma.proforma.findUniqueOrThrow({ where: { id: quote.id } });
      const order = (await app.get(OrdersService).validate(quote.id, actor, {
        mode: outcome.share ? 'PARTIAL' : 'FULL',
        method: outcome.paid,
        ...(outcome.share
          ? {
              amount: total.times(outcome.share).toDecimalPlaces(0).toFixed(0),
              balanceDueAt: dateIn(outcome.due ?? 30, Date.now()),
            }
          : {}),
      })) as Saved;
      return { id: order.id };
    });
    if ('quote' in outcome) {
      if (outcome.quote === 'EXPIRED')
        plan(sale.day - validity - 1, 9, name + ':end', async () =>
          proformas.expire((await result<Saved>(name)).id, actor).then(() => null),
        );
      if (outcome.quote === 'CANCELLED')
        plan(sale.day - 3, 9, name + ':end', async () =>
          proformas.cancel((await result<Saved>(name)).id, actor).then(() => null),
        );
      continue;
    }
    const order = async () => (await result<Saved>(name)).id;
    const invoices = app.get(InvoicesService);
    if (outcome.invoiced)
      plan(sale.day, 15, name + ':invoice', async () => {
        const invoice = (await invoices.createFromOrder(await order(), actor)) as Saved;
        await invoices.issue(invoice.id, actor);
        return { id: invoice.id };
      });
    if (outcome.delivered !== undefined)
      plan(outcome.delivered, 16, name + ':delivery', async () => {
        const deliveries = app.get(DeliveriesService);
        const note = (await deliveries.create(await order(), actor, {
          operationKey: uuid(name + ':delivery'),
          lines: (outcome.partial ? sold.slice(0, 1) : sold).map(({ item, quantity }) => ({
            storeId,
            productId: item.id,
            quantity: String(outcome.partial ?? quantity),
          })),
        })) as Saved;
        await deliveries.confirm(await order(), note.id, actor);
        return { id: note.id };
      });
    const { settled, returned } = outcome;
    if (settled)
      plan(settled[0], 11, name + ':settled', async () => {
        const { total, amountPaid } = await prisma.salesOrder.findUniqueOrThrow({
          where: { id: await order() },
        });
        await app.get(PaymentsService).record(await order(), actor, {
          amount: total.minus(amountPaid).toFixed(2),
          method: settled[1],
          idempotencyKey: uuid(name + ':settled'),
          externalReference: 'REG-DEMO-' + index,
        });
      });
    if (returned)
      plan(returned.day, 14, name + ':return', async () => {
        const line = await prisma.invoiceLine.findFirstOrThrow({
          where: { productId: sold[0].item.id, invoice: { orderId: await order(), status: 'ISSUED' } },
        });
        await app.get(CreditNotesService).customerReturn(line.invoiceId, adminId, {
          operationKey: uuid(name + ':return'),
          reason: returned.restock
            ? 'Article non adapté, rendu en bon état'
            : 'Articles abîmés pendant le transport',
          lines: [{ invoiceLineId: line.id, quantity: String(returned.quantity) }],
          restock: returned.restock,
          refundMethod: 'MOBILE_MONEY',
        });
      });
  }

  // Stock
  const transfers = app.get(TransfersService);
  for (const transfer of demo.TRANSFERS) {
    const name = 'transfer:' + transfer.number;
    plan(transfer.day, 13, name, async () => {
      const created = (await transfers.create({
        number: transfer.number,
        originId: stores[0].id,
        destinationId: stores[1].id,
        actorId: adminId,
        lines: lines(transfer.lines).map(({ item, quantity }) => ({
          productId: item.id,
          quantity: String(quantity),
        })),
      })) as Saved;
      if (transfer.state === 'DRAFT') return { id: created.id };
      await transfers.approve(created.id, adminId);
      await transfers.ship(created.id, adminId);
      return { id: created.id };
    });
    if (transfer.state === 'RECEIVED')
      plan(transfer.day - 1, 12, name + ':received', async () => {
        const { id } = await result<Saved>(name);
        const shipped = await prisma.stockTransferLine.findMany({
          where: { transferId: id },
          orderBy: { id: 'asc' },
        });
        await transfers.receive({
          id,
          actorId: adminId,
          operationKey: uuid(name + ':received'),
          finalize: true,
          lines: shipped.map((line, index) => {
            const damaged = index ? 0 : (transfer.damaged ?? 0);
            return {
              lineId: line.id,
              received: line.quantity.minus(damaged).toFixed(0),
              damaged: String(damaged),
              missing: '0',
            };
          }),
        });
      });
  }
  plan(30, 14, 'adjustment:out', () =>
    app
      .get(InventoryService)
      .adjust({
        storeId: stores[0].id,
        productId: products.get('ampoule-12')!.id,
        direction: 'OUT',
        quantity: '6',
        reason: 'Ampoules cassées en rayon',
        operationKey: uuid('adjustment:out'),
        actorId: adminId,
      })
      .then(() => null),
  );

  // Dépenses
  const expenses = app.get(ExpensesService);
  for (const [index, expense] of demo.EXPENSES.entries())
    plan(expense.day, 17, 'expense:' + index, async () => {
      const category =
        (await prisma.expenseCategory.findUnique({ where: { name: expense.category } })) ??
        ((await expenses.createCategory(expense.category, adminId)) as Saved);
      const { id } = (await expenses.create(
        {
          storeId: stores[expense.store].id,
          categoryId: category.id,
          description: expense.description,
          amount: String(expense.amount),
          ...(expense.tax ? { taxAmount: String(expense.tax) } : {}),
          operationKey: uuid('expense:' + index),
        },
        adminId,
      )) as Saved;
      const { outcome } = expense;
      if (outcome === 'CANCELLED') await expenses.cancel(id, 'Achat reporté au mois prochain', adminId);
      if (outcome === 'DRAFT' || outcome === 'CANCELLED') return;
      await expenses.approve(id, adminId);
      if (outcome === 'APPROVED') return;
      const method = outcome === 'REFUNDED' ? 'MOBILE_MONEY' : outcome;
      await expenses.pay(
        id,
        method === 'CASH'
          ? { method, sessionId: await session(expense.store) }
          : { method, reference: 'DEP-DEMO-' + index },
        adminId,
      );
      if (outcome === 'REFUNDED')
        await expenses.refund(id, 'Réparation prise en charge par le propriétaire', adminId);
    });

  // Suivi commercial
  const workspace = app.get(CommercialWorkspaceService);
  for (const months of [2, 1, 0]) {
    const today = new Date(midnight);
    const month = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - months, 1))
      .toISOString()
      .slice(0, 7);
    demo.GOALS.forEach(([revenue, sales, collected], index) =>
      plan(months ? months * 30 : 1, 8, `goal:${month}:${index}`, () =>
        workspace
          .setGoal(adminId, employees[index], {
            month,
            revenue: String(revenue),
            sales,
            collected: String(collected),
          })
          .then(() => null),
      ),
    );
  }
  for (const [index, [customer, day, due, note, done]] of demo.REMINDERS.entries()) {
    const name = 'reminder:' + index;
    plan(day, 14, name, async () => {
      const reminder = await workspace.createReminder(seller(customer), {
        customerId: customers[customer],
        dueAt: dateIn(due),
        note,
      });
      return { id: reminder.id };
    });
    if (done)
      plan(-due, 15, name + ':done', async () =>
        workspace.completeReminder(seller(customer), (await result<Saved>(name)).id).then(() => null),
      );
  }

  // Les employés ne découvrent pas trois mois de notifications à leur première connexion.
  plan(2, 8, 'notifications:read', async () => {
    for (const employee of employees) await app.get(NotificationsService).mark(employee);
  });

  // Le comptant du jour entre dans la session ouverte du magasin.
  plan(0, 0, 'cash:open', async () => [await session(0), await session(1)]);

  steps.sort((left, right) => left.at - right.at);
  for (const [index, step] of steps.entries()) {
    setClock(step.at < midnight ? new Date(step.at) : null);
    try {
      await once(step.name, step.run);
    } catch (error) {
      throw new Error(`${step.name} : ${error instanceof Error ? error.message : String(error)}`, {
        cause: error,
      });
    }
    if ((index + 1) % 20 === 0) process.stdout.write(`${index + 1}/${steps.length} opérations\n`);
  }
  setClock(null);

  const accounting = app.get<AccountingPort>(ACCOUNTING);
  let cycle;
  do cycle = await accounting.runAutomaticCycle();
  while (cycle.processed > 0);
  if (cycle.failed) process.stdout.write(`Pièces comptables à régulariser : ${cycle.failed}\n`);
  process.stdout.write(
    `Terminé : ${products.size} produits, ${customers.length} clients, ${demo.SALES.length} devis et ventes.\n`,
  );
}

async function run(): Promise<void> {
  process.env.LEDGER_AUTOMATION_WORKER = 'false';
  process.env.COMMERCIAL_ALERTS_WORKER = 'false';
  assertDevelopmentDatabase();
  installClock();
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
  try {
    await seed(app);
  } finally {
    setClock(null);
    await app.close();
  }
}
run().catch((error: unknown) => {
  process.stderr.write((error instanceof Error ? error.message : 'Erreur inconnue') + '\n');
  process.exitCode = 1;
});
