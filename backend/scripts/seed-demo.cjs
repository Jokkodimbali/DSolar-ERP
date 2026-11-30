/*
 * Données de démonstration DSolar ERP.
 * Ajout idempotent, sans suppression ni remise à zéro des données existantes.
 * Exécution strictement limitée à NODE_ENV=development et à une base locale
 * dsolar_dev/dsolar_erp ou à l'endpoint Neon develop de ce projet.
 */
const { createHash } = require('node:crypto');
const path = require('node:path');
const { PrismaClient, Prisma } = require('@prisma/client');
const argon2 = require('argon2');

if (typeof process.loadEnvFile === 'function' && (!process.env.DATABASE_URL || !process.env.DIRECT_URL)) {
  process.loadEnvFile(path.resolve(__dirname, '../.env'));
}

function assertDevelopmentDatabase() {
  if (process.env.DB_REQUIRE_RESTRICTED_ROLE === 'true') {
    throw new Error(
      'Seed refusé : utilisez le rôle de développement autorisé, pas le rôle runtime restreint.',
    );
  }
  if (process.env.NODE_ENV !== 'development') {
    throw new Error('Seed refusé : NODE_ENV doit être development.');
  }
  const urls = [process.env.DATABASE_URL, process.env.DIRECT_URL];
  const parsed = urls.map((value) => {
    try {
      return new URL(value || '');
    } catch {
      throw new Error('Seed refusé : URL de base absente ou invalide.');
    }
  });
  for (const url of parsed) {
    const local =
      ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) &&
      ['/dsolar_dev', '/dsolar_erp'].includes(url.pathname);
    const neonDevelopment =
      /^ep-spring-base-be9h3hza(?:-pooler)?\.c-9\.us-east-2\.aws\.neon\.tech$/.test(url.hostname) &&
      url.pathname === '/dsolar_erp';
    if (!['postgres:', 'postgresql:'].includes(url.protocol) || (!local && !neonDevelopment)) {
      throw new Error(
        'Seed refusé : seule une base locale de développement ou la branche Neon develop DSolar est autorisée.',
      );
    }
  }
  const target = (url) => `${url.hostname.replace('-pooler', '')}${url.pathname}`;
  if (target(parsed[0]) !== target(parsed[1])) {
    throw new Error('Seed refusé : DATABASE_URL et DIRECT_URL doivent viser la même base de développement.');
  }
}

function id(name) {
  const bytes = createHash('md5')
    .update('dsolar-demo:' + name)
    .digest();
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}
const D = (value) => new Prisma.Decimal(value);

async function upsert(model, unique, data) {
  return model.upsert({ where: unique, create: data, update: {} });
}

async function ensurePostedEntry(prisma, entry, lines) {
  if (await prisma.ledgerEntry.findUnique({ where: { operationKey: entry.operationKey } })) return;
  const draft = await prisma.ledgerEntry.create({ data: { ...entry, lines: { create: lines } } });
  await prisma.ledgerEntry.update({ where: { id: draft.id }, data: { postedAt: new Date() } });
}

async function main() {
  assertDevelopmentDatabase();
  const prisma = new PrismaClient();
  try {
    const demoYear = new Date().getUTCFullYear();
    const periodNow = new Date();
    const day = new Date(
      Date.UTC(periodNow.getUTCFullYear(), periodNow.getUTCMonth(), periodNow.getUTCDate()),
    );
    let period = await prisma.ledgerPeriod.findFirst({
      where: { startsAt: { lte: day }, endsAt: { gte: day } },
    });
    if (!period) {
      const startsAt = new Date(Date.UTC(periodNow.getUTCFullYear(), 0, 1));
      const endsAt = new Date(Date.UTC(periodNow.getUTCFullYear(), 11, 31));
      const overlap = await prisma.ledgerPeriod.findFirst({
        where: { startsAt: { lte: endsAt }, endsAt: { gte: startsAt } },
      });
      if (!overlap)
        period = await prisma.ledgerPeriod.create({
          data: {
            id: id('ledger-period:' + periodNow.getUTCFullYear()),
            name: `Exercice démo ${periodNow.getUTCFullYear()}`,
            startsAt,
            endsAt,
          },
        });
      else period = overlap;
    }
    const passwordHash = await argon2.hash('Demo1234!');
    const permissions = [
      'users.manage',
      'stores.read',
      'stores.manage',
      'products.read',
      'products.manage',
      'inventory.read',
      'inventory.manage',
      'sales.read',
      'sales.manage',
    ];
    for (const code of permissions) {
      await upsert(prisma.permission, { code }, { id: id('permission:' + code), code, description: code });
    }
    const adminRole = await upsert(
      prisma.role,
      { code: 'ADMIN' },
      { id: id('role:ADMIN'), code: 'ADMIN', name: 'Administrateur' },
    );
    const keeperRole = await upsert(
      prisma.role,
      { code: 'MAGASINIER' },
      { id: id('role:MAGASINIER'), code: 'MAGASINIER', name: 'Magasinier' },
    );
    const allPermissions = await prisma.permission.findMany({ where: { code: { in: permissions } } });
    const keeperPermissions = new Set(['stores.read', 'products.read', 'inventory.read', 'inventory.manage']);
    for (const permission of allPermissions) {
      await upsert(
        prisma.rolePermission,
        { roleId_permissionId: { roleId: adminRole.id, permissionId: permission.id } },
        { roleId: adminRole.id, permissionId: permission.id },
      );
      if (keeperPermissions.has(permission.code)) {
        await upsert(
          prisma.rolePermission,
          { roleId_permissionId: { roleId: keeperRole.id, permissionId: permission.id } },
          { roleId: keeperRole.id, permissionId: permission.id },
        );
      }
    }

    const admin = await upsert(
      prisma.user,
      { email: 'demo.admin@dsolar.sn' },
      {
        id: id('user:admin'),
        email: 'demo.admin@dsolar.sn',
        fullName: 'Administrateur Démo',
        passwordHash,
        roles: { create: [{ roleId: adminRole.id }] },
      },
    );
    const storekeeper = await upsert(
      prisma.user,
      { email: 'demo.magasinier@dsolar.sn' },
      {
        id: id('user:storekeeper'),
        email: 'demo.magasinier@dsolar.sn',
        fullName: 'Awa Diop — Magasin',
        passwordHash,
        roles: { create: [{ roleId: keeperRole.id }] },
      },
    );
    await prisma.userRole.upsert({
      where: { userId_roleId: { userId: admin.id, roleId: adminRole.id } },
      create: { userId: admin.id, roleId: adminRole.id },
      update: {},
    });
    await prisma.userRole.upsert({
      where: { userId_roleId: { userId: storekeeper.id, roleId: keeperRole.id } },
      create: { userId: storekeeper.id, roleId: keeperRole.id },
      update: {},
    });

    const stores = [];
    for (const value of [
      { code: 'DEMO-DKR', name: 'Dépôt Dakar', address: 'Zone industrielle, Dakar' },
      { code: 'DEMO-THS', name: 'Agence Thiès', address: 'Route de Dakar, Thiès' },
    ])
      stores.push(
        await upsert(prisma.store, { code: value.code }, { id: id('store:' + value.code), ...value }),
      );
    for (const store of stores) {
      await prisma.userStoreAccess.upsert({
        where: { userId_storeId: { userId: admin.id, storeId: store.id } },
        create: { userId: admin.id, storeId: store.id },
        update: {},
      });
      await prisma.userStoreAccess.upsert({
        where: { userId_storeId: { userId: storekeeper.id, storeId: store.id } },
        create: { userId: storekeeper.id, storeId: store.id },
        update: {},
      });
    }

    const categoryRows = [
      ['SOLAR', 'Énergie solaire'],
      ['BATTERIES', 'Batteries et stockage'],
      ['POMPES', 'Pompage solaire'],
    ];
    const categories = {};
    for (const [code, name] of categoryRows)
      categories[code] = await upsert(prisma.category, { code }, { id: id('category:' + code), code, name });
    const brand = await upsert(
      prisma.brand,
      { name: 'D-Solar Demo' },
      { id: id('brand:dsolar-demo'), name: 'D-Solar Demo' },
    );
    const tax = await upsert(
      prisma.taxRegime,
      { code: 'DEMO-TVA-18' },
      {
        id: id('tax:demo-tva-18'),
        code: 'DEMO-TVA-18',
        name: 'TVA démonstration 18 %',
        rate: D('18'),
        legalBasis: 'Jeu de données de démonstration',
      },
    );
    const productRows = [
      {
        sku: 'DEMO-PV-550',
        name: 'Panneau solaire monocristallin 550 W',
        categoryId: categories.SOLAR.id,
        unit: 'PIECE',
        purchase: '95000',
        sale: '135000',
        stock: '24',
      },
      {
        sku: 'DEMO-BAT-5K',
        name: 'Batterie lithium 5 kWh',
        categoryId: categories.BATTERIES.id,
        unit: 'PIECE',
        purchase: '480000',
        sale: '650000',
        stock: '8',
      },
      {
        sku: 'DEMO-INV-5K',
        name: 'Onduleur hybride 5 kW',
        categoryId: categories.SOLAR.id,
        unit: 'PIECE',
        purchase: '310000',
        sale: '425000',
        stock: '11',
      },
      {
        sku: 'DEMO-PUMP-2',
        name: 'Pompe solaire immergée 2 HP',
        categoryId: categories.POMPES.id,
        unit: 'PIECE',
        purchase: '220000',
        sale: '315000',
        stock: '6',
      },
      {
        sku: 'DEMO-CABLE-6',
        name: 'Câble solaire 6 mm² (mètre)',
        categoryId: categories.SOLAR.id,
        unit: 'METRE',
        purchase: '950',
        sale: '1500',
        stock: '180',
      },
      {
        sku: 'DEMO-CTRL-40',
        name: 'Régulateur MPPT 40 A',
        categoryId: categories.SOLAR.id,
        unit: 'PIECE',
        purchase: '72000',
        sale: '105000',
        stock: '3',
      },
    ];
    const products = [];
    for (const row of productRows) {
      const product = await upsert(
        prisma.product,
        { sku: row.sku },
        {
          id: id('product:' + row.sku),
          sku: row.sku,
          name: row.name,
          unit: row.unit,
          categoryId: row.categoryId,
          brandId: brand.id,
          taxRegimeId: tax.id,
          description: 'Article de démonstration — données fictives.',
        },
      );
      products.push({ ...product, seed: row });
      const openPrice = await prisma.productPrice.findFirst({
        where: { productId: product.id, validTo: null },
      });
      if (!openPrice)
        await prisma.productPrice.create({
          data: {
            id: id('price:' + row.sku),
            productId: product.id,
            purchasePrice: D(row.purchase),
            salePrice: D(row.sale),
          },
        });
    }
    for (const store of stores)
      for (const product of products) {
        const stock = await prisma.storeStock.upsert({
          where: { storeId_productId: { storeId: store.id, productId: product.id } },
          create: {
            id: id(`stock:${store.code}:${product.sku}`),
            storeId: store.id,
            productId: product.id,
            quantity: D(store.code === 'DEMO-DKR' ? product.seed.stock : '4'),
            reserved: D('0'),
          },
          update: {},
        });
        product[`stock:${store.code}`] = stock;
      }

    const supplierRows = [
      {
        name: 'Soleil Distribution Sénégal',
        taxId: 'SN-0084521-A2',
        phone: '+221 33 820 14 50',
        email: 'ventes@soleildistribution.example',
        address: 'Rufisque, Sénégal',
      },
      {
        name: 'Équipements Électriques du Sahel',
        taxId: 'SN-0042218-B1',
        phone: '+221 77 440 28 19',
        email: 'contact@eesahel.example',
        address: 'Thiès, Sénégal',
      },
      {
        name: 'Pompes & Irrigation Afrique',
        taxId: 'SN-0018673-C3',
        phone: '+221 76 110 63 24',
        email: 'commercial@pia.example',
        address: 'Diamniadio, Sénégal',
      },
    ];
    const suppliers = [];
    for (const value of supplierRows) {
      const found = await prisma.supplier.findFirst({ where: { name: value.name } });
      suppliers.push(found ?? (await prisma.supplier.create({ data: value })));
    }
    const customers = [];
    for (const value of [
      {
        name: 'Ferme de Keur Massar',
        taxId: 'SN-CLIENT-1001',
        phone: '+221 77 300 10 01',
        email: 'achats@fermekm.example',
        address: 'Keur Massar, Dakar',
      },
      {
        name: 'Coopérative agricole de Thiès',
        taxId: 'SN-CLIENT-1002',
        phone: '+221 76 300 10 02',
        email: 'contact@coopthies.example',
        address: 'Thiès, Sénégal',
      },
      {
        name: 'Mamadou Ndiaye',
        phone: '+221 70 300 10 03',
        email: 'm.ndiaye@example.test',
        address: 'Mbour, Sénégal',
      },
    ]) {
      const found = await prisma.customer.findFirst({ where: { name: value.name } });
      customers.push(found ?? (await prisma.customer.create({ data: value })));
    }

    const po = await upsert(
      prisma.purchaseOrder,
      { number: `DEMO-ACH-${demoYear}-001` },
      {
        id: id('purchase-order:001'),
        number: `DEMO-ACH-${demoYear}-001`,
        supplierId: suppliers[0].id,
        status: 'DRAFT',
        lines: {
          create: [
            {
              id: id('purchase-line:001'),
              productId: products[0].id,
              quantity: D('20'),
              unitCost: D(products[0].seed.purchase),
            },
            {
              id: id('purchase-line:002'),
              productId: products[2].id,
              quantity: D('5'),
              unitCost: D(products[2].seed.purchase),
            },
          ],
        },
      },
    );
    let receipt = await prisma.goodsReceipt.findUnique({
      where: { number: `DEMO-REC-${demoYear}-001` },
      include: { lines: true },
    });
    if (!receipt)
      receipt = await prisma.goodsReceipt.create({
        data: {
          id: id('receipt:001'),
          number: `DEMO-REC-${demoYear}-001`,
          purchaseOrderId: po.id,
          storeId: stores[0].id,
          status: 'DRAFT',
          lines: {
            create: [
              {
                id: id('receipt-line:001'),
                productId: products[0].id,
                quantity: D('20'),
                unitCost: D(products[0].seed.purchase),
              },
              {
                id: id('receipt-line:002'),
                productId: products[2].id,
                quantity: D('5'),
                unitCost: D(products[2].seed.purchase),
              },
            ],
          },
        },
        include: { lines: true },
      });
    const returnLine = receipt.lines[0];
    if (!(await prisma.supplierReturn.findFirst({ where: { operationKey: id('supplier-return:key:001') } })))
      await prisma.supplierReturn.create({
        data: {
          id: id('supplier-return:001'),
          receiptId: receipt.id,
          operationKey: id('supplier-return:key:001'),
          reason: 'Démonstration — emballage endommagé',
          total: D('95000'),
          createdBy: admin.id,
          lines: {
            create: [
              {
                id: id('supplier-return-line:001'),
                receiptLineId: returnLine.id,
                quantity: D('1'),
                unitCost: D(products[0].seed.purchase),
                total: D(products[0].seed.purchase),
              },
            ],
          },
        },
      });

    await upsert(
      prisma.proforma,
      { number: 'PF-DEMO1' },
      {
        id: id('proforma:001'),
        number: 'PF-DEMO1',
        customerId: customers[0].id,
        status: 'DRAFT',
        total: D('318600'),
        lines: {
          create: [
            {
              id: id('proforma-line:001'),
              productId: products[0].id,
              storeId: stores[0].id,
              quantity: D('2'),
              unitPrice: D('135000'),
              discount: D('0'),
              taxRate: D('18'),
              lineTotal: D('318600'),
            },
          ],
        },
      },
    );
    const order = await upsert(
      prisma.salesOrder,
      { number: `DEMO-CMD-${demoYear}-001` },
      {
        id: id('sales-order:001'),
        number: `DEMO-CMD-${demoYear}-001`,
        customerId: customers[1].id,
        status: 'DRAFT',
        paymentStatus: 'UNPAID',
        total: D('371700'),
        lines: {
          create: [
            {
              id: id('sales-line:001'),
              productId: products[3].id,
              storeId: stores[0].id,
              quantity: D('1'),
              unitPrice: D('315000'),
              taxRate: D('18'),
              discount: D('0'),
              lineTotal: D('371700'),
            },
          ],
        },
      },
    );
    await upsert(
      prisma.deliveryNote,
      { number: `DEMO-BL-${demoYear}-001` },
      {
        id: id('delivery:001'),
        number: `DEMO-BL-${demoYear}-001`,
        orderId: order.id,
        status: 'DRAFT',
        lines: {
          create: [
            {
              id: id('delivery-line:001'),
              productId: products[3].id,
              storeId: stores[0].id,
              quantity: D('1'),
            },
          ],
        },
      },
    );
    const invoiceCanBeIssued = !!period && !period.closedAt;
    let invoice = await upsert(
      prisma.invoice,
      { number: `DEMO-FACT-${demoYear}-001` },
      {
        id: id('invoice:001'),
        number: `DEMO-FACT-${demoYear}-001`,
        customerId: customers[0].id,
        status: invoiceCanBeIssued ? 'ISSUED' : 'DRAFT',
        ...(invoiceCanBeIssued ? { issuedAt: day } : {}),
        totalHt: D('135000'),
        totalTax: D('24300'),
        totalTtc: D('159300'),
        lines: {
          create: [
            {
              id: id('invoice-line:001'),
              productId: products[0].id,
              quantity: D('1'),
              unitPrice: D('135000'),
              discount: D('0'),
              taxRate: D('18'),
              taxAmount: D('24300'),
              lineTotal: D('159300'),
            },
          ],
        },
      },
    );
    if (invoiceCanBeIssued && invoice.status === 'DRAFT') {
      invoice = await prisma.invoice.update({
        where: { id: invoice.id },
        data: { status: 'ISSUED', issuedAt: day },
      });
    }
    const creditNoteNumber = `DEMO-AV-${demoYear}-001`;
    if (
      invoice.status === 'ISSUED' &&
      !(await prisma.creditNote.findUnique({ where: { number: creditNoteNumber } }))
    ) {
      await prisma.creditNote.create({
        data: {
          id: id('credit-note:001'),
          number: creditNoteNumber,
          invoiceId: invoice.id,
          amount: D('11800'),
          reason: 'Avoir de démonstration — retour partiel',
          issuedAt: invoice.issuedAt ?? day,
          netAmount: D('10000'),
          taxAmount: D('1800'),
          lines: {
            create: [
              {
                id: id('credit-note-line:001'),
                invoiceLineId: id('invoice-line:001'),
                netAmount: D('10000'),
                taxAmount: D('1800'),
              },
            ],
          },
        },
      });
    }

    const transfer = await upsert(
      prisma.stockTransfer,
      { number: `DEMO-TR-${demoYear}-001` },
      {
        id: id('transfer:001'),
        number: `DEMO-TR-${demoYear}-001`,
        originId: stores[0].id,
        destinationId: stores[1].id,
        status: 'DRAFT',
        createdById: admin.id,
        lines: { create: [{ id: id('transfer-line:001'), productId: products[0].id, quantity: D('2') }] },
      },
    );
    const inventory = await prisma.inventorySession.upsert({
      where: { id: id('inventory:001') },
      create: { id: id('inventory:001'), storeId: stores[0].id, status: 'DRAFT' },
      update: {},
    });
    for (const product of products.slice(0, 4)) {
      const stock = product[`stock:${stores[0].code}`];
      await prisma.inventoryLine.upsert({
        where: { sessionId_productId: { sessionId: inventory.id, productId: product.id } },
        create: {
          id: id('inventory-line:' + product.seed.sku),
          sessionId: inventory.id,
          productId: product.id,
          expected: stock.quantity,
          expectedStockRevision: stock.physicalRevision ?? 0,
        },
        update: {},
      });
    }

    const expenseCategoryRows = [
      'Transport et livraison',
      'Électricité et eau',
      'Fournitures de bureau',
      'Maintenance',
    ];
    const expenseCategories = [];
    for (const name of expenseCategoryRows)
      expenseCategories.push(
        await upsert(prisma.expenseCategory, { name }, { id: id('expense-category:' + name), name }),
      );
    await upsert(
      prisma.expense,
      { operationKey: id('expense:key:001') },
      {
        id: id('expense:001'),
        operationKey: id('expense:key:001'),
        storeId: stores[0].id,
        categoryId: expenseCategories[0].id,
        description: 'Transport de matériel vers un site client (démo)',
        amount: D('18500'),
        status: 'DRAFT',
        createdBy: admin.id,
      },
    );
    const register = await upsert(
      prisma.cashRegister,
      { storeId_name: { storeId: stores[0].id, name: 'Caisse principale — Démo' } },
      {
        id: id('cash-register:001'),
        storeId: stores[0].id,
        name: 'Caisse principale — Démo',
      },
    );
    const openSession = await prisma.cashSession.findFirst({
      where: { registerId: register.id, closedAt: null },
    });
    if (!openSession)
      await prisma.cashSession.create({
        data: {
          id: id('cash-session:001'),
          registerId: register.id,
          opening: D('250000'),
          openedBy: admin.id,
        },
      });

    const accounts = [];
    const accountRows = [
      ['571000', 'Caisse principale', 'ASSET'],
      ['521000', 'Banque principale', 'ASSET'],
      ['401000', 'Fournisseurs', 'LIABILITY'],
      ['411000', 'Clients', 'ASSET'],
      ['701000', 'Ventes de marchandises', 'REVENUE'],
      ['601000', 'Achats de marchandises', 'EXPENSE'],
      ['445700', 'TVA collectée', 'LIABILITY'],
      ['445600', 'TVA déductible', 'ASSET'],
      ['625000', 'Transport et déplacements', 'EXPENSE'],
      ['101000', 'Capital social', 'EQUITY'],
    ];
    for (const [code, name, category] of accountRows) {
      const account = await upsert(
        prisma.ledgerAccount,
        { code },
        { id: id('ledger-account:' + code), code, name },
      );
      accounts.push({ code, account });
      const classification = await prisma.ledgerAccountClassification.findUnique({
        where: { accountId: account.id },
      });
      if (!classification)
        await prisma.ledgerAccountClassification.create({
          data: { accountId: account.id, category, classifiedBy: admin.id },
        });
    }
    const journals = {};
    for (const [code, name] of [
      ['VE', 'Ventes'],
      ['AC', 'Achats'],
      ['BQ', 'Banque'],
      ['CA', 'Caisse'],
      ['OD', 'Opérations diverses'],
    ])
      journals[code] = await upsert(
        prisma.ledgerJournal,
        { code },
        { id: id('ledger-journal:' + code), code, name },
      );
    const accountByCode = Object.fromEntries(accounts.map(({ code, account }) => [code, account]));
    const rules = [
      ['INVOICE', journals.VE, '411000', '701000', '445700'],
      ['GOODS_RECEIPT', journals.AC, '601000', '401000', null],
      ['CASH_IN', journals.CA, '571000', '411000', null],
      ['CASH_OUT', journals.CA, '625000', '571000', null],
    ];
    for (const [key, journal, debit, credit, taxCode] of rules) {
      const data = {
        key,
        journalId: journal.id,
        debitAccountId: accountByCode[debit].id,
        creditAccountId: accountByCode[credit].id,
        taxAccountId: taxCode ? accountByCode[taxCode].id : null,
      };
      await prisma.ledgerPostingRule.upsert({ where: { key }, create: data, update: {} });
    }
    if (period)
      await prisma.ledgerAutomation.upsert({
        where: { periodId: period.id },
        create: { periodId: period.id, enabled: false, actorId: admin.id },
        update: {},
      });

    if (period && !period.closedAt) {
      const operationKey = id('ledger-entry:key:001');
      if (!(await prisma.ledgerEntry.findUnique({ where: { operationKey } }))) {
        await prisma.ledgerEntry.create({
          data: {
            id: id('ledger-entry:001'),
            operationKey,
            journalId: journals.OD.id,
            periodId: period.id,
            date: day,
            description: 'Écriture de démonstration en brouillon',
            actorId: admin.id,
            lines: {
              create: [
                {
                  id: id('ledger-line:001'),
                  accountId: accountByCode['625000'].id,
                  debit: D('25000'),
                  credit: D('0'),
                },
                {
                  id: id('ledger-line:002'),
                  accountId: accountByCode['571000'].id,
                  debit: D('0'),
                  credit: D('25000'),
                },
              ],
            },
          },
        });
      }
    }

    const bankAccount = await prisma.ledgerBankAccount.upsert({
      where: { accountId: accountByCode['521000'].id },
      create: {
        id: id('bank-account:001'),
        accountId: accountByCode['521000'].id,
        name: 'Compte bancaire de démonstration',
      },
      update: {},
    });
    if (
      !(await prisma.ledgerBankStatement.findUnique({
        where: { bankAccountId_reference: { bankAccountId: bankAccount.id, reference: 'RELEVE-DEMO-001' } },
      }))
    ) {
      const startsAt = new Date(Date.UTC(periodNow.getUTCFullYear(), periodNow.getUTCMonth(), 1));
      const endsAt = new Date(Date.UTC(periodNow.getUTCFullYear(), periodNow.getUTCMonth() + 1, 0));
      const overlap = await prisma.ledgerBankStatement.findFirst({
        where: { bankAccountId: bankAccount.id, startsAt: { lte: endsAt }, endsAt: { gte: startsAt } },
      });
      if (!overlap)
        await prisma.ledgerBankStatement.create({
          data: {
            id: id('bank-statement:001'),
            bankAccountId: bankAccount.id,
            reference: 'RELEVE-DEMO-001',
            startsAt,
            endsAt,
            opening: D('1000000'),
            closing: D('1250000'),
            createdBy: admin.id,
            lines: {
              create: [
                {
                  id: id('bank-line:001'),
                  reference: 'VIR-DEMO-001',
                  date: day,
                  description: 'Virement client de démonstration',
                  amount: D('250000'),
                },
              ],
            },
          },
        });
    }

    if (period && !period.closedAt) {
      await ensurePostedEntry(
        prisma,
        {
          id: id('ledger-entry:bank-demo'),
          operationKey: id('ledger-entry:key:bank-demo'),
          journalId: journals.BQ.id,
          periodId: period.id,
          date: day,
          description: 'Virement client de démonstration — écriture validée',
          actorId: admin.id,
          sourceType: null,
          sourceId: null,
        },
        [
          {
            id: id('ledger-line:bank-demo'),
            accountId: accountByCode['521000'].id,
            debit: D('250000'),
            credit: D('0'),
          },
          {
            id: id('ledger-line:receivable-demo'),
            accountId: accountByCode['411000'].id,
            debit: D('0'),
            credit: D('250000'),
          },
        ],
      );
    }

    const auditEvents = [
      ['EXPENSE_CREATED', 'Expense', id('expense:001'), stores[0].id],
      ['SALES_ORDER_DRAFT_CREATED', 'SalesOrder', order.id, stores[0].id],
      ['GOODS_RECEIPT_DRAFT_CREATED', 'GoodsReceipt', receipt.id, stores[0].id],
      ['TRANSFER_DRAFT_CREATED', 'StockTransfer', transfer.id, stores[0].id],
    ];
    for (let i = 0; i < auditEvents.length; i++) {
      const [action, entityType, entityId, storeId] = auditEvents[i];
      await prisma.auditLog.createMany({
        skipDuplicates: true,
        data: [
          {
            id: id('audit:' + action),
            actorId: i === 3 ? storekeeper.id : admin.id,
            action,
            entityType,
            entityId,
            storeId,
            payload: action.startsWith('TRANSFER_') ? { destinationId: stores[1].id } : undefined,
            createdAt: new Date(Date.now() - (i + 1) * 60 * 60 * 1000),
          },
        ],
      });
    }

    process.stdout.write(
      [
        'Jeu de démonstration ajouté (sans suppression de données).',
        'Comptes : demo.admin@dsolar.sn / Demo1234! ; demo.magasinier@dsolar.sn / Demo1234!',
        `Magasins : ${stores.length} · Produits : ${products.length} · Clients : ${customers.length} · Fournisseurs : ${suppliers.length}`,
        'Ventes, achats, retours, inventaire, transferts, caisse, dépenses, comptabilité, banque et journal sont alimentés en brouillons ou données de démonstration.',
      ].join('\n') + '\n',
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  process.stderr.write((error instanceof Error ? error.message : 'Erreur pendant le seed') + '\n');
  process.exitCode = 1;
});
