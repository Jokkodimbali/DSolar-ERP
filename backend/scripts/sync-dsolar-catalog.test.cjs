'use strict';

const assert = require('node:assert/strict');
const { afterEach, test } = require('node:test');
const {
  buildSiteProduct,
  calculateAvailableStock,
  calculateTtcCents,
  createSiteClient,
  extractWattage,
  expectedTaxRate,
  INTERVAL_MS,
  normalizeSiteCategory,
  parseFamilyFilter,
  requestJson,
  synchronize,
  uploadProductImage,
} = require('./sync-dsolar-catalog.cjs');

const originalFetch = global.fetch;
afterEach(() => {
  global.fetch = originalFetch;
});

test('calcule le TTC depuis le prix HT et n’accepte que 0 % ou 18 %', () => {
  assert.equal(calculateTtcCents('100.00', '18.0000'), 11800n);
  assert.equal(calculateTtcCents('100.01', '18.0000'), 11801n);
  assert.equal(calculateTtcCents('100.01', '0.0000'), 10001n);
  assert.throws(() => calculateTtcCents('100.00', '5.0000'), /Seuls 0 % et 18 %/);
});

test('le garde-fou laisse passer chaque cycle planifié toutes les six heures', () => {
  // Le cycle précédent est horodaté après son démarrage : à six heures pile, un sur deux sautait.
  assert.ok(INTERVAL_MS <= 6 * 60 * 60 * 1000 - 15 * 60 * 1000);
  assert.ok(INTERVAL_MS >= 5 * 60 * 60 * 1000);
});

test('calcule le stock vendable entier en ignorant les magasins inactifs', () => {
  assert.equal(
    calculateAvailableStock([
      { quantity: '2.900', reserved: '0.200', store: { status: 'ACTIVE' } },
      { quantity: '1.000', reserved: '0.000', store: { status: 'ACTIVE' } },
      { quantity: '9.000', reserved: '0.000', store: { status: 'INACTIVE' } },
    ]),
    3,
  );
  assert.equal(calculateAvailableStock([{ quantity: '1.000', reserved: '3.000' }]), 0);
});

test('extrait uniquement les puissances explicites sans confondre kWh et kW', () => {
  assert.equal(extractWattage('Centrale solaire 30 kW triphasée'), 30_000);
  assert.equal(extractWattage('Panneau 580 W'), 580);
  assert.equal(extractWattage('Batterie lithium 5,12 kWh'), 0);
  assert.equal(extractWattage('Support de panneau'), 0);
  assert.equal(extractWattage('Pompe solaire 2 200 W - 60 m3/h'), 2_200);
  assert.equal(extractWattage('Centrale de puissance 10.000 Wc'), 10_000);
  assert.equal(extractWattage('Mini-centrale de 1500 Wc', 'Panneaux de 560 Wp'), 1_500);
  assert.equal(extractWattage('Onduleur 1,5 kW'), 1_500);
});

test('normalise les catégories reconnues et conserve les autres libellés français', () => {
  assert.equal(normalizeSiteCategory('Batteries solaires'), 'battery');
  assert.equal(normalizeSiteCategory('Panneaux solaires'), 'panel');
  assert.equal(normalizeSiteCategory('Régulateurs'), 'Régulateurs');
  assert.equal(normalizeSiteCategory(null), 'Autres produits');
});

test('applique la règle fiscale automatique 0 % / 18 % par produit', () => {
  assert.equal(expectedTaxRate('Batterie lithium', 'Accessoires'), 0);
  assert.equal(expectedTaxRate('Panneau photovoltaïque', null), 0);
  assert.equal(expectedTaxRate('Régulateur solaire', null), 0);
  assert.equal(expectedTaxRate('Support de fixation', null), 0);
  assert.equal(expectedTaxRate('Control Box batterie haute tension', 'Batteries'), 18);
  assert.equal(expectedTaxRate('Pompe solaire', 'Pompes solaires'), 18);
});

test('valide le filtre de familles et refuse les familles inconnues', () => {
  assert.deepEqual([...parseFamilyFilter(' agricultural, plumbing, electricity ')], [
    'agricultural',
    'plumbing',
    'electricity',
  ]);
  assert.equal(parseFamilyFilter(''), null);
  assert.throws(() => parseFamilyFilter('solar,other'), /DSOLAR_CATALOG_FAMILIES/);
});

test('prépare une fiche stable, TTC et dépublie les produits inactifs', () => {
  const now = new Date('2026-12-11T12:00:00.000Z');
  const base = {
    id: 'b5a97a9a-6391-4ab9-b793-a405c30f3539',
    sku: 'DSA-00000001',
    name: 'Batterie solaire 5,12 kWh',
    description: 'Batterie lithium pour installation solaire.',
    active: true,
    category: { name: 'Batteries solaires' },
    taxRegime: { rate: '0.0000', validFrom: null, validTo: null },
    prices: [{ salePrice: '125000.00', validFrom: new Date('2026-01-01T00:00:00.000Z'), validTo: null }],
    stocks: [{ quantity: '4.000', reserved: '1.000', store: { status: 'ACTIVE' } }],
    imageAssets: [{ id: 'image-id', mimeType: 'image/jpeg' }],
  };
  const result = buildSiteProduct(base, '18.0000', now);
  assert.equal(result.id, base.id);
  assert.equal(result.payload.price, 125000);
  assert.equal(result.payload.sku, base.sku);
  assert.equal(result.payload.stock, 3);
  assert.equal(result.payload.wattage, 0);
  assert.equal(Object.hasOwn(result.payload, 'imageUrl'), false);
  assert.equal(result.payload.isApproved, true);
  assert.equal(Object.hasOwn(result.payload, 'pdfUrl'), false);
  assert.equal(Object.hasOwn(result.payload, 'specs'), false);

  assert.throws(
    () => buildSiteProduct({ ...base, active: true, prices: [] }, '18.0000', now),
    /sans prix de vente/,
  );
  assert.throws(
    () => buildSiteProduct({ ...base, taxRegime: { ...base.taxRegime, rate: '18.0000' } }, '18.0000', now),
    /doit être à 0 %.*Corriger le régime/,
  );
  const inactive = buildSiteProduct({ ...base, active: false, prices: [] }, '18.0000', now);
  assert.equal(inactive.payload.price, 0);
  assert.equal(inactive.payload.isApproved, false);
  assert.equal(Object.hasOwn(inactive.payload, 'imageUrl'), false);
});

test('réessaie seulement les appels idempotents', async () => {
  let calls = 0;
  global.fetch = async () => {
    calls++;
    return calls === 1
      ? new Response('temporarily unavailable', { status: 503 })
      : new Response('{"ok":true}', { status: 200, headers: { 'content-type': 'application/json' } });
  };
  assert.deepEqual(
    await requestJson('https://site.test/api/products/id', { method: 'PUT', retrySafe: true }),
    { ok: true },
  );
  assert.equal(calls, 2);

  calls = 0;
  global.fetch = async () => {
    calls++;
    return new Response('temporarily unavailable', { status: 503 });
  };
  await assert.rejects(requestJson('https://site.test/api/auth/login', { method: 'POST' }), /HTTP 503/);
  assert.equal(calls, 1);
});

test('réessaie la connexion au site après un timeout transitoire', async () => {
  const paths = [];
  global.fetch = async (url) => {
    const path = new URL(String(url)).pathname;
    paths.push(path);
    if (path === '/api/auth/login' && paths.filter((item) => item === path).length === 1) {
      throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
    }
    if (path === '/api/auth/login') {
      return new Response('{"accessToken":"temporary-test-token"}', {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    return new Response('{"ready":true,"version":1}', {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };

  const site = createSiteClient({
    baseUrl: 'https://site.test/api',
    email: 'admin@example.test',
    password: 'not-a-real-password',
  });
  await site.verifySyncContract();

  assert.deepEqual(paths, ['/api/auth/login', '/api/auth/login', '/api/products/integrations/erp/health']);
});

test('remplace une photo sur un identifiant Cloudinary stable signé', async () => {
  let uploadedForm;
  global.fetch = async (_url, init) => {
    uploadedForm = init.body;
    return new Response(
      JSON.stringify({
        secure_url: 'https://res.cloudinary.com/demo/image/upload/v1/erp-products/erp-product-id.jpg',
        public_id: 'erp-products/erp-product-id',
        resource_type: 'image',
        type: 'upload',
        version: 1,
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };
  const image = await uploadProductImage(Buffer.from('jpeg'), 'image/jpeg', {
    cloudName: 'demo',
    apiKey: 'key',
    signature: 'signature',
    publicId: 'erp-products/erp-product-id',
    timestamp: 1,
    overwrite: true,
  });
  assert.equal(image.publicId, 'erp-products/erp-product-id');
  assert.equal(uploadedForm.get('public_id'), 'erp-products/erp-product-id');
  assert.equal(uploadedForm.has('folder'), false);
  assert.equal(uploadedForm.get('overwrite'), 'true');
  await assert.rejects(
    uploadProductImage(Buffer.from('jpeg'), 'image/jpeg', {
      cloudName: 'demo',
      apiKey: 'key',
      signature: 'signature',
      publicId: 'erp-products/erp-product-id',
      timestamp: 1,
    }),
    /Signature Cloudinary incomplète/,
  );
  await assert.rejects(uploadProductImage(Buffer.alloc(2 * 1024 * 1024 + 1), 'image/jpeg', {}), /2 Mio/);
});

test('refuse toute écriture si le site ne déclare pas le contrat idempotent', async () => {
  const calls = [];
  global.fetch = async (url, init) => {
    calls.push({ url: String(url), method: init.method });
    if (String(url).endsWith('/auth/login')) {
      return new Response('{"accessToken":"test-token"}', {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    return new Response('{"message":"Not Found"}', {
      status: 404,
      headers: { 'content-type': 'application/json' },
    });
  };
  const site = createSiteClient({
    baseUrl: 'https://site.test/api',
    email: 'admin@example.test',
    password: 'not-logged',
  });
  await assert.rejects(site.verifySyncContract(), /déployer le contrat idempotent/);
  assert.deepEqual(
    calls.map((call) => call.method),
    ['POST', 'GET'],
  );
});

function makePrisma(product, categoryRows = []) {
  const auditWrites = [];
  return {
    auditWrites,
    category: {
      async findMany() {
        return categoryRows;
      },
    },
    product: {
      async findMany() {
        return product ? [product] : [];
      },
    },
    companySettings: {
      async findFirst() {
        return { defaultTaxRate: '18.0000' };
      },
    },
    imageAsset: {
      async findUnique() {
        return null;
      },
    },
    auditLog: {
      async findFirst() {
        return null;
      },
      async findMany() {
        return [];
      },
      async create(input) {
        auditWrites.push(input);
        return input;
      },
    },
  };
}

function makeProduct(overrides = {}) {
  return {
    id: 'b5a97a9a-6391-4ab9-b793-a405c30f3539',
    sku: 'DSA-00000001',
    name: 'Panneau solaire 580 W',
    description: 'Panneau photovoltaïque monocristallin.',
    active: true,
    category: { name: 'Panneaux solaires' },
    taxRegime: { rate: '0.0000', validFrom: null, validTo: null },
    prices: [{ salePrice: '100.00', validFrom: new Date('2026-01-01T00:00:00.000Z'), validTo: null }],
    stocks: [{ quantity: '10.000', reserved: '2.000', store: { status: 'ACTIVE' } }],
    imageAssets: [],
    ...overrides,
  };
}

test('le mode dry-run valide les produits sans appeler l’API', async () => {
  const prisma = makePrisma(makeProduct());
  const result = await synchronize(prisma, { dryRun: true, now: new Date('2026-12-11T12:00:00.000Z') });
  assert.deepEqual(result, { skipped: false, dryRun: true, total: 1 });
  assert.equal(prisma.auditWrites.length, 0);
});

test('le filtre non solaire exclut les articles solaires avant le contrôle TVA', async () => {
  const solarWithUnconfirmedTax = makeProduct({
    name: 'Batterie solaire 5,12 kWh',
    category: { name: 'Batteries solaires' },
    taxRegime: { rate: '18.0000', validFrom: null, validTo: null },
  });
  const result = await synchronize(makePrisma(solarWithUnconfirmedTax), {
    dryRun: true,
    families: 'agricultural,plumbing,electricity',
    now: new Date('2026-12-11T12:00:00.000Z'),
  });
  assert.deepEqual(result, { skipped: false, dryRun: true, total: 0 });
});

test('une catégorie SOLAR explicite prime sur le mot câble dans le nom', async () => {
  const solarCable = makeProduct({
    name: 'Câble solaire 6 mm² (mètre)',
    categoryId: 'solar-category',
    category: { name: 'Énergie solaire' },
    taxRegime: { rate: '18.0000', validFrom: null, validTo: null },
  });
  const result = await synchronize(
    makePrisma(solarCable, [{ id: 'solar-category', parentId: null, code: 'SOLAR' }]),
    {
      dryRun: true,
      families: 'agricultural,plumbing,electricity',
      now: new Date('2026-12-11T12:00:00.000Z'),
    },
  );
  assert.deepEqual(result, { skipped: false, dryRun: true, total: 0 });
});

test('le filtre de familles valide les articles plomberie sélectionnés', async () => {
  const plumbing = makeProduct({
    name: 'Tuyau PVC 25 mm',
    category: { name: 'Matériel plomberie' },
    taxRegime: { rate: '18.0000', validFrom: null, validTo: null },
  });
  const result = await synchronize(makePrisma(plumbing), {
    dryRun: true,
    families: ['agricultural', 'plumbing', 'electricity'],
    now: new Date('2026-12-11T12:00:00.000Z'),
  });
  assert.deepEqual(result, { skipped: false, dryRun: true, total: 1 });
});

test('une fiche active sans prix bloque avant toute requête au site', async () => {
  let calls = 0;
  global.fetch = async () => {
    calls++;
    throw new Error('Aucune requête distante ne doit avoir lieu.');
  };
  const prisma = makePrisma(makeProduct({ prices: [] }));
  await assert.rejects(
    synchronize(prisma, {
      now: new Date('2026-12-11T12:00:00.000Z'),
      apiBaseUrl: 'https://site.test/api',
      adminEmail: 'admin@example.test',
      adminPassword: 'secret',
    }),
    /sans prix de vente/,
  );
  assert.equal(calls, 0);
});

test('les relances réutilisent le même PUT et le même UUID ERP', async () => {
  const product = makeProduct();
  const prisma = makePrisma(product);
  const putRequests = [];
  global.fetch = async (url, init) => {
    const parsedUrl = new URL(String(url));
    if (parsedUrl.pathname.endsWith('/auth/login')) {
      return new Response('{"accessToken":"test-token"}', {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    if (parsedUrl.pathname.endsWith('/products/integrations/erp/health')) {
      return new Response('{"ready":true,"version":1}', {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    if (init.method === 'PUT' && parsedUrl.pathname.endsWith(`/products/integrations/erp/${product.id}`)) {
      putRequests.push({ url: parsedUrl.toString(), body: JSON.parse(init.body) });
      return new Response(JSON.stringify({ id: product.id }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    throw new Error(`Route inattendue: ${init.method} ${parsedUrl.pathname}`);
  };

  const options = {
    now: new Date('2026-12-11T12:00:00.000Z'),
    apiBaseUrl: 'https://site.test/api',
    adminEmail: 'admin@example.test',
    adminPassword: 'secret',
  };
  await synchronize(prisma, options);
  await synchronize(prisma, options);

  assert.equal(putRequests.length, 2);
  assert.equal(putRequests[0].url, putRequests[1].url);
  assert.equal(putRequests[0].body.price, 100);
  assert.equal(putRequests[0].body.wattage, 580);
  assert.equal(putRequests[0].body.stock, 8);
  assert.equal(
    prisma.auditWrites.filter((write) => write.data.action === 'CATALOG_SYNC_COMPLETED').length,
    2,
  );
});

async function payloadSentTo(healthBody) {
  const product = makeProduct();
  let body;
  global.fetch = async (url, init) => {
    const { pathname } = new URL(String(url));
    const reply = (data) =>
      new Response(JSON.stringify(data), { status: 200, headers: { 'content-type': 'application/json' } });
    if (pathname.endsWith('/auth/login')) return reply({ accessToken: 'test-token' });
    if (pathname.endsWith('/health')) return reply(healthBody);
    body = JSON.parse(init.body);
    return reply({ id: product.id });
  };
  await synchronize(makePrisma(product), {
    now: new Date('2026-12-11T12:00:00.000Z'),
    apiBaseUrl: 'https://site.test/api',
    adminEmail: 'admin@example.test',
    adminPassword: 'secret',
  });
  return body;
}

test('transmet le taux de TVA au site qui déclare l’accepter', async () => {
  const body = await payloadSentTo({ ready: true, version: 1, taxRate: true });
  assert.equal(
    body.taxRate,
    buildSiteProduct(makeProduct(), '18.0000', new Date('2026-12-11T12:00:00.000Z')).taxRate,
  );
});

const sheetBytes = Buffer.from('%PDF-1.4\n%%EOF\n');
const sheetPublicId = `erp-sheets/erp-sheet-${makeProduct().id}`;
const sheetUrl = `https://res.cloudinary.com/demo/image/upload/v7/${sheetPublicId}.pdf`;

async function syncWithSheet(healthBody, publishedLogs = []) {
  const product = makeProduct({
    imageAssets: [{ id: 'sheet-id', kind: 'PRODUCT_SHEET', mimeType: 'application/pdf' }],
  });
  const prisma = makePrisma(product);
  prisma.imageAsset.findUnique = async () => ({ mimeType: 'application/pdf', data: sheetBytes });
  prisma.auditLog.findMany = async () => publishedLogs;
  const paths = [];
  let body;
  global.fetch = async (url, init) => {
    const { pathname, hostname } = new URL(String(url));
    paths.push(pathname);
    const reply = (data) =>
      new Response(JSON.stringify(data), { status: 200, headers: { 'content-type': 'application/json' } });
    if (pathname.endsWith('/auth/login')) return reply({ accessToken: 'test-token' });
    if (pathname.endsWith('/health')) return reply(healthBody);
    if (pathname.endsWith(`/cloudinary/signature/erp-sheet/${product.id}`))
      return reply({
        cloudName: 'demo',
        apiKey: 'key',
        signature: 'sig',
        publicId: sheetPublicId,
        timestamp: 1,
        overwrite: true,
        access_mode: 'public',
      });
    if (hostname === 'api.cloudinary.com')
      return reply({
        resource_type: 'image',
        type: 'upload',
        public_id: sheetPublicId,
        version: 7,
        secure_url: sheetUrl,
      });
    body = JSON.parse(init.body);
    return reply({ id: product.id });
  };
  await synchronize(prisma, {
    now: new Date('2026-12-11T12:00:00.000Z'),
    apiBaseUrl: 'https://site.test/api',
    adminEmail: 'admin@example.test',
    adminPassword: 'secret',
  });
  const published = prisma.auditWrites.find((write) => write.data.action === 'CATALOG_PRODUCT_PUBLISHED');
  return { body, paths, published: published?.data.payload };
}

test('envoie la fiche technique au site qui déclare l’accepter', async () => {
  const { body, published } = await syncWithSheet({ ready: true, version: 1, sheets: true });
  assert.equal(body.pdfUrl, sheetUrl);
  assert.equal(published.sheetUrl, sheetUrl);
});

test('ne renvoie pas une fiche inchangée', async () => {
  const sheetSha256 = require('node:crypto').createHash('sha256').update(sheetBytes).digest('hex');
  const { body, paths } = await syncWithSheet({ ready: true, version: 1, sheets: true }, [
    { entityId: makeProduct().id, payload: { sheetSha256, sheetUrl } },
  ]);
  assert.equal(body.pdfUrl, sheetUrl);
  assert.equal(
    paths.some((path) => path.includes('/signature/')),
    false,
  );
});

test('n’envoie pas de fiche à un site pas encore mis à jour', async () => {
  const { body, paths } = await syncWithSheet({ ready: true, version: 1 });
  assert.equal(Object.hasOwn(body, 'pdfUrl'), false);
  assert.equal(
    paths.some((path) => path.includes('/signature/')),
    false,
  );
});

test('une fiche PDF n’est jamais prise pour la photo', () => {
  const sheet = { id: 'sheet-id', kind: 'PRODUCT_SHEET', mimeType: 'application/pdf' };
  const photo = { id: 'photo-id', kind: 'PRODUCT_PHOTO', mimeType: 'image/png' };
  const built = buildSiteProduct(
    makeProduct({ imageAssets: [sheet, photo] }),
    '18.0000',
    new Date('2026-12-11T12:00:00.000Z'),
  );
  assert.equal(built.image.id, 'photo-id');
  assert.equal(built.sheet.id, 'sheet-id');
});

test('n’envoie pas le taux de TVA à un site pas encore mis à jour', async () => {
  const body = await payloadSentTo({ ready: true, version: 1 });
  assert.equal(Object.hasOwn(body, 'taxRate'), false);
});
