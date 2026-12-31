/* Render cron: ERP catalogue -> site catalogue. */
'use strict';

const { createHash } = require('node:crypto');
const { PrismaClient } = require('@prisma/client');

const SOURCE = 'dsolar-erp-to-site';
const FAMILY_BY_ROOT_CODE = new Map([
  ['DSOLAR-FAMILY-SOLAR', 'solar'],
  ['SOLAR', 'solar'],
  ['DSOLAR-FAMILY-AGRICULTURE', 'agricultural'],
  ['DSOLAR-FAMILY-PLUMBING', 'plumbing'],
  ['DSOLAR-FAMILY-ELECTRICITY', 'electricity'],
]);
const SUPPORTED_FAMILIES = new Set(FAMILY_BY_ROOT_CODE.values());
// Un peu moins que la période du cron (6 h) : le cycle précédent est horodaté après son démarrage.
const INTERVAL_MS = 5.5 * 60 * 60 * 1000;
const SITE_LOGIN_TIMEOUT_MS = 90_000;
const PAGE_SIZE = 100;
// Keep the publisher aligned with the ERP media upload boundary (2 MiB).
const MAX_PHOTO_BYTES = 2 * 1024 * 1024;
// Aligné sur la limite des fiches techniques de l’ERP (4 Mio).
const MAX_SHEET_BYTES = 4 * 1024 * 1024;
const MAX_SITE_PRICE_CENTS = 999_999_999_999n;
const MAX_SITE_STOCK = 2_147_483_647n;
const ACCESSIBLE_IMAGE_MIME_TYPES = new Set(['image/jpeg', 'image/png']);

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function hasFlag(flag, argv = process.argv) {
  return argv.includes(flag);
}

function apiUrl(baseUrl, path) {
  return `${baseUrl.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`;
}

function decimalToScaledInteger(value, scale) {
  const text = value && typeof value.toFixed === 'function' ? value.toFixed(scale) : String(value);
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(text);
  if (!match) throw new Error(`Valeur décimale invalide: ${text}`);
  const fraction = (match[3] ?? '').padEnd(scale, '0');
  const factor = 10n ** BigInt(scale);
  const scaled = BigInt(match[2]) * factor + BigInt(fraction || '0');
  return match[1] ? -scaled : scaled;
}

function centsToNumber(cents) {
  if (cents < 0n || cents > MAX_SITE_PRICE_CENTS) {
    throw new Error('Prix TTC hors limites pour le catalogue du site.');
  }
  const result = Number(cents) / 100;
  if (!Number.isFinite(result) || !Number.isSafeInteger(Number(cents))) {
    throw new Error('Prix TTC non représentable sans perte de précision.');
  }
  return result;
}

function calculateTtcCents(priceHt, taxRate) {
  const rate = Number(taxRate && typeof taxRate.toFixed === 'function' ? taxRate.toFixed(4) : taxRate);
  if (![0, 18].includes(rate)) {
    throw new Error(`Taux de TVA non pris en charge: ${String(taxRate)}. Seuls 0 % et 18 % sont autorisés.`);
  }
  const htCents = decimalToScaledInteger(priceHt, 2);
  if (htCents < 0n) throw new Error('Le prix HT ne peut pas être négatif.');
  return (htCents * BigInt(100 + rate) + 50n) / 100n;
}

function calculateAvailableStock(stocks) {
  const milliUnits = stocks.reduce((total, stock) => {
    if (stock.store && stock.store.status !== 'ACTIVE') return total;
    return total + decimalToScaledInteger(stock.quantity, 3) - decimalToScaledInteger(stock.reserved, 3);
  }, 0n);
  if (milliUnits <= 0n) return 0;
  const wholeUnits = milliUnits / 1_000n;
  if (wholeUnits > MAX_SITE_STOCK)
    throw new Error('Stock disponible hors limites pour le catalogue du site.');
  return Number(wholeUnits);
}

function extractWattage(name, description = '') {
  // « 2 200 W » et « 10.000 Wc » : un groupe de trois chiffres est un séparateur de milliers.
  const expression = /(\d{1,3}(?:[ \u00a0\u202f]\d{3})+|\d+(?:[.,]\d+)?)\s*(kW[pc]?|W[pc]?)\b/i;
  for (const text of [name, description]) {
    const match = expression.exec(String(text ?? ''));
    if (!match) continue;
    const multiplier = /^k/i.test(match[2]) ? 1_000 : 1;
    let digits = match[1].replace(/\s/g, '');
    if (multiplier === 1 && /^\d{1,3}[.,]\d{3}$/.test(digits)) digits = digits.replace(/[.,]/, '');
    const magnitude = Number(digits.replace(',', '.'));
    const watts = Math.round(magnitude * multiplier);
    if (Number.isSafeInteger(watts) && watts > 0 && watts <= 2_147_483_647) return watts;
  }
  // The site requires an integer. Zero means "not specified" and its UI hides that badge.
  return 0;
}

function normalizeSiteCategory(name) {
  const category = String(name ?? '').trim();
  if (!category) return 'Autres produits';
  const normalized = category
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();
  if (normalized.includes('panneau') || normalized.includes('panel')) return 'panel';
  if (normalized.includes('batterie') || normalized.includes('battery')) return 'battery';
  if (normalized.includes('onduleur') || normalized.includes('inverter')) return 'inverter';
  if (normalized.includes('centrale') || normalized.includes('kit')) return 'kit';
  return category;
}

function familyForProduct(product, categories) {
  let categoryId = product.categoryId;
  const visited = new Set();
  while (categoryId && !visited.has(categoryId)) {
    visited.add(categoryId);
    const category = categories.get(categoryId);
    if (!category) break;
    const family = FAMILY_BY_ROOT_CODE.get(category.code);
    if (family) return family;
    categoryId = category.parentId;
  }

  const label = `${product.category?.name ?? ''} ${product.name ?? ''}`
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();
  if (/(agric|agro|irrig|semence|engrais|tracteur|motopompe|elevage|jardin)/.test(label))
    return 'agricultural';
  if (/(plomb|sanitaire|robinet|tuyau|raccord|canalisation|lavabo|douche)/.test(label)) return 'plumbing';
  if (/(electric|cable|wire|disjonct|breaker|interrupteur|prise|ampoule|luminaire|eclairage)/.test(label))
    return 'electricity';
  return 'solar';
}

function parseFamilyFilter(value) {
  if (value === undefined || value === null || (typeof value === 'string' && !value.trim())) return null;
  const values = Array.isArray(value) ? value : String(value).split(',');
  const families = [...new Set(values.map((item) => String(item).trim().toLowerCase()).filter(Boolean))];
  const unsupported = families.filter((family) => !SUPPORTED_FAMILIES.has(family));
  if (!families.length || unsupported.length) {
    throw new Error(
      'DSOLAR_CATALOG_FAMILIES doit contenir uniquement solar, agricultural, plumbing ou electricity.',
    );
  }
  return new Set(families);
}

function isTaxRegimeCurrent(regime, now) {
  if (!regime) return false;
  return (!regime.validFrom || regime.validFrom <= now) && (!regime.validTo || regime.validTo > now);
}

function currentPrice(prices, now) {
  return prices.find((price) => price.validFrom <= now && (!price.validTo || price.validTo > now)) ?? null;
}

function expectedTaxRate(name, categoryName) {
  const label = `${name} ${categoryName ?? ''}`
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();
  return !label.includes('control box') && /(batter|panneau|regulateur|support)/.test(label) ? 0 : 18;
}

function buildSiteProduct(product, defaultTaxRate, now = new Date()) {
  const name = String(product.name ?? '').trim();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(product.id ?? '')) {
    throw new Error('Identifiant ERP invalide; impossible de garantir un upsert idempotent.');
  }
  if (name.length < 3 || name.length > 200) throw new Error('Nom produit requis entre 3 et 200 caractères.');

  const description = String(product.description ?? '');
  if (description.length > 200_000) throw new Error('Description trop longue pour le catalogue du site.');
  const sku = String(product.sku ?? '').trim();
  if (!sku || sku.length > 32)
    throw new Error('Une référence SKU valide est requise pour publier le produit.');

  const price = currentPrice(product.prices ?? [], now);
  let priceTtc = 0;
  let effectiveTaxRate = 0;
  if (price) {
    const regime = isTaxRegimeCurrent(product.taxRegime, now) ? product.taxRegime : null;
    const rate = regime?.rate ?? defaultTaxRate;
    if (rate === null || rate === undefined) {
      throw new Error('Aucun régime fiscal valide ni taux fiscal par défaut pour calculer le prix TTC.');
    }
    effectiveTaxRate = Number(rate && typeof rate.toFixed === 'function' ? rate.toFixed(4) : rate);
    const expectedRate = expectedTaxRate(name, product.category?.name);
    if (effectiveTaxRate !== expectedRate) {
      throw new Error(
        `Régime fiscal incohérent: ${name} doit être à ${expectedRate} % selon la règle catalogue. Corriger le régime dans le catalogue avant la synchronisation.`,
      );
    }
    priceTtc = centsToNumber(calculateTtcCents(price.salePrice, rate));
  } else if (product.active) {
    throw new Error('Produit actif sans prix de vente en vigueur; publication refusée.');
  } else if (product.prices?.length) {
    const lastPrice = product.prices[0];
    const regime = isTaxRegimeCurrent(product.taxRegime, now) ? product.taxRegime : null;
    const rate = regime?.rate ?? defaultTaxRate ?? 0;
    effectiveTaxRate = Number(rate && typeof rate.toFixed === 'function' ? rate.toFixed(4) : rate);
    priceTtc = centsToNumber(calculateTtcCents(lastPrice.salePrice, rate));
  }

  const category = normalizeSiteCategory(product.category?.name);
  if (category.length > 200) throw new Error('Catégorie trop longue pour le catalogue du site.');
  const family = product.family ?? 'solar';
  if (!['solar', 'agricultural', 'plumbing', 'electricity'].includes(family))
    throw new Error(`Famille produit non prise en charge: ${String(family)}.`);

  return {
    id: product.id,
    payload: {
      sku,
      name,
      description,
      category,
      family,
      price: priceTtc,
      wattage: extractWattage(name, description),
      stock: calculateAvailableStock(product.stocks ?? []),
      isApproved: Boolean(product.active),
    },
    taxRate: effectiveTaxRate,
    priceHt: price?.salePrice?.toFixed?.(2) ?? product.prices?.[0]?.salePrice?.toFixed?.(2) ?? '0.00',
    image: product.imageAssets?.find((asset) => asset.kind !== 'PRODUCT_SHEET') ?? null,
    sheet: product.imageAssets?.find((asset) => asset.kind === 'PRODUCT_SHEET') ?? null,
    sku: product.sku,
  };
}

async function readResponseText(response, maxBytes = 1_000_000) {
  const declaredSize = Number(response.headers.get('content-length') ?? 0);
  if (declaredSize > maxBytes) throw new Error('Réponse distante trop volumineuse.');
  if (!response.body) return '';
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      throw new Error('Réponse distante trop volumineuse.');
    }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks).toString('utf8');
}

function isRetryable(error) {
  return (
    !(error instanceof HttpError) ||
    error.status === 408 ||
    error.status === 425 ||
    error.status === 429 ||
    error.status >= 500
  );
}

async function requestJson(url, options = {}) {
  const {
    retrySafe = false,
    maxAttempts = retrySafe ? 3 : 1,
    timeoutMs = 30_000,
    maxBytes = 1_000_000,
    ...init
  } = options;
  let lastError;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const response = await fetch(url, {
        ...init,
        signal: AbortSignal.timeout(timeoutMs),
        redirect: 'error',
      });
      const text = await readResponseText(response, maxBytes);
      if (!response.ok)
        throw new HttpError(response.status, `HTTP ${response.status} sur ${new URL(url).pathname}.`);
      if (!text) return {};
      try {
        return JSON.parse(text);
      } catch {
        throw new Error('Réponse JSON invalide du service distant.');
      }
    } catch (error) {
      const timedOut = error?.name === 'TimeoutError' || error?.name === 'AbortError';
      lastError = timedOut
        ? new Error(`Délai dépassé après ${timeoutMs} ms sur ${new URL(url).pathname}.`, { cause: error })
        : error;
      if (!retrySafe || attempt === maxAttempts || !isRetryable(lastError)) break;
      console.warn(
        `Appel distant en échec, nouvelle tentative ${attempt + 1}/${maxAttempts}: ${lastError.message}`,
      );
      await sleep(400 * 2 ** (attempt - 1));
    }
  }
  throw lastError;
}

function createSiteClient({ baseUrl, email, password }) {
  if (!baseUrl || !email || !password) {
    throw new Error(
      'Configurer DSOLAR_SITE_API_URL, DSOLAR_SITE_ADMIN_EMAIL et DSOLAR_SITE_ADMIN_PASSWORD dans Render.',
    );
  }
  const root = baseUrl.replace(/\/+$/, '');
  let accessToken = null;

  async function login() {
    const response = await requestJson(apiUrl(root, '/auth/login'), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, password }),
      retrySafe: true,
      maxAttempts: 3,
      timeoutMs: SITE_LOGIN_TIMEOUT_MS,
    });
    if (typeof response.accessToken !== 'string' || !response.accessToken) {
      throw new Error('Connexion admin au site invalide: jeton absent.');
    }
    accessToken = response.accessToken;
  }

  async function call(path, method, body) {
    if (!accessToken) await login();
    const send = () =>
      requestJson(apiUrl(root, path), {
        method,
        headers: {
          authorization: `Bearer ${accessToken}`,
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        retrySafe: method === 'GET' || method === 'PUT',
      });
    try {
      return await send();
    } catch (error) {
      if (!(error instanceof HttpError) || error.status !== 401) throw error;
      await login();
      return send();
    }
  }

  return {
    async verifySyncContract() {
      let response;
      try {
        response = await call('/products/integrations/erp/health', 'GET');
      } catch (error) {
        if (error instanceof HttpError && error.status === 404) {
          throw new Error(
            'API du site non prête: déployer le contrat idempotent /products/integrations/erp avant d’activer le cron.',
          );
        }
        throw error;
      }
      if (response.ready !== true || response.version !== 1) {
        throw new Error('Version de synchronisation ERP du site incompatible; aucune écriture effectuée.');
      }
      return { acceptsTaxRate: response.taxRate === true, acceptsSheets: response.sheets === true };
    },
    upsertProduct(id, payload) {
      return call(`/products/integrations/erp/${encodeURIComponent(id)}`, 'PUT', payload);
    },
    signProductImage(id) {
      return call(`/cloudinary/signature/erp-product/${encodeURIComponent(id)}`, 'GET');
    },
    signProductSheet(id) {
      return call(`/cloudinary/signature/erp-sheet/${encodeURIComponent(id)}`, 'GET');
    },
  };
}

async function uploadProductImage(imageBytes, mimeType, signature) {
  const isSheet = mimeType === 'application/pdf';
  if (!isSheet && !ACCESSIBLE_IMAGE_MIME_TYPES.has(mimeType))
    throw new Error(`Format photo non pris en charge: ${mimeType}.`);
  const maxBytes = isSheet ? MAX_SHEET_BYTES : MAX_PHOTO_BYTES;
  if (!Buffer.isBuffer(imageBytes) || imageBytes.length === 0 || imageBytes.length > maxBytes) {
    throw new Error(
      `${isSheet ? 'Document PDF absent ou supérieur' : 'Photo absente ou supérieure'} à ${maxBytes / 1024 / 1024} Mio.`,
    );
  }
  const cloudName = String(signature.cloudName ?? '');
  const apiKey = String(signature.apiKey ?? '');
  const sign = String(signature.signature ?? '');
  const publicId = String(signature.publicId ?? '');
  if (!/^[a-zA-Z0-9_-]+$/.test(cloudName) || !apiKey || !sign || !publicId || signature.overwrite !== true) {
    throw new Error('Signature Cloudinary incomplète.');
  }
  if (typeof signature.timestamp !== 'number' || !Number.isInteger(signature.timestamp)) {
    throw new Error('Horodatage de signature Cloudinary invalide.');
  }

  const url = `https://api.cloudinary.com/v1_1/${cloudName}/image/upload`;
  const attempts = 3;
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const form = new FormData();
      form.append(
        'file',
        new Blob([imageBytes], { type: mimeType }),
        isSheet ? 'fiche.pdf' : mimeType === 'image/png' ? 'product.png' : 'product.jpg',
      );
      form.append('api_key', apiKey);
      form.append('timestamp', String(signature.timestamp));
      form.append('signature', sign);
      if (typeof signature.folder === 'string' && signature.folder) {
        form.append('folder', signature.folder);
      }
      form.append('access_mode', String(signature.access_mode ?? 'public'));
      form.append('public_id', publicId);
      form.append('overwrite', 'true');
      const response = await fetch(url, {
        method: 'POST',
        body: form,
        signal: AbortSignal.timeout(60_000),
        redirect: 'error',
      });
      const responseText = await readResponseText(response, 1_000_000);
      if (!response.ok) throw new HttpError(response.status, `Cloudinary HTTP ${response.status}.`);
      const value = JSON.parse(responseText);
      if (!value || value.resource_type !== 'image' || value.type !== 'upload')
        throw new Error('Cloudinary a renvoyé une ressource photo inattendue.');
      if (value.public_id !== publicId)
        throw new Error('Cloudinary n’a pas conservé l’identifiant photo stable.');
      const imageUrl = validateCloudinaryDeliveryUrl(value.secure_url, {
        cloudName,
        publicId,
        version: value.version,
        mimeType,
      });
      return { imageUrl, publicId };
    } catch (error) {
      lastError = error;
      if (attempt === attempts || !isRetryable(error)) break;
      await sleep(500 * 2 ** (attempt - 1));
    }
  }
  throw lastError;
}

function validateCloudinaryDeliveryUrl(value, { cloudName, publicId, version, mimeType }) {
  const allowedFormats =
    {
      'image/png': ['png'],
      'image/jpeg': ['jpg', 'jpeg'],
      'application/pdf': ['pdf'],
    }[mimeType] ?? [];
  const expectedId =
    mimeType === 'application/pdf'
      ? /^erp-sheets\/erp-sheet-[a-zA-Z0-9_-]+$/
      : /^erp-products\/erp-product-[a-zA-Z0-9_-]+$/;
  if (
    !/^[a-zA-Z0-9_-]+$/.test(cloudName) ||
    !expectedId.test(publicId) ||
    !allowedFormats.length ||
    !Number.isSafeInteger(version) ||
    version < 1
  ) {
    throw new Error('Métadonnées Cloudinary invalides pour l’URL photo.');
  }
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error('Cloudinary a renvoyé une URL photo invalide.');
  }
  const expectedPaths = allowedFormats.map(
    (format) => `/${cloudName}/image/upload/v${version}/${publicId}.${format}`,
  );
  if (
    url.origin !== 'https://res.cloudinary.com' ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !expectedPaths.includes(url.pathname)
  ) {
    throw new Error('Cloudinary a renvoyé une URL photo non autorisée.');
  }
  return url.toString();
}

async function readProducts(prisma, now = new Date()) {
  const products = [];
  let cursor;
  const categoryRows = prisma.category?.findMany
    ? await prisma.category.findMany({ select: { id: true, parentId: true, code: true } })
    : [];
  const categories = new Map(categoryRows.map((category) => [category.id, category]));
  for (;;) {
    const page = await prisma.product.findMany({
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      take: PAGE_SIZE,
      // L’article « Installation » est une prestation interne : il n’est pas publié sur le site.
      where: { id: { not: 'f0000000-0000-4000-8000-000000000001' } },
      orderBy: { id: 'asc' },
      include: {
        category: { select: { name: true } },
        taxRegime: { select: { rate: true, validFrom: true, validTo: true } },
        prices: {
          where: { validFrom: { lte: now } },
          orderBy: { validFrom: 'desc' },
          take: 10,
          select: { salePrice: true, validFrom: true, validTo: true },
        },
        stocks: {
          select: {
            quantity: true,
            reserved: true,
            store: { select: { status: true } },
          },
        },
        imageAssets: {
          where: { kind: { in: ['PRODUCT_PHOTO', 'PRODUCT_SHEET'] } },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          select: { id: true, kind: true, mimeType: true },
        },
      },
    });
    products.push(
      ...page.map((product) => ({
        ...product,
        family: familyForProduct(product, categories),
      })),
    );
    if (page.length < PAGE_SIZE) break;
    cursor = page[page.length - 1].id;
  }
  return products;
}

async function latestPublishedStates(prisma, productIds) {
  const stateByProductId = new Map();
  for (let offset = 0; offset < productIds.length; offset += 500) {
    const ids = productIds.slice(offset, offset + 500);
    const logs = await prisma.auditLog.findMany({
      where: {
        action: 'CATALOG_PRODUCT_PUBLISHED',
        entityType: 'Product',
        entityId: { in: ids },
      },
      orderBy: { createdAt: 'desc' },
      select: { entityId: true, payload: true },
    });
    for (const log of logs) {
      if (!stateByProductId.has(log.entityId)) stateByProductId.set(log.entityId, log.payload ?? {});
    }
  }
  return stateByProductId;
}

async function validateProducts(products, defaultTaxRate, now) {
  const valid = [];
  const errors = [];
  for (const product of products) {
    try {
      valid.push(buildSiteProduct(product, defaultTaxRate, now));
    } catch (error) {
      errors.push(`${product.sku ?? product.id}: ${error.message}`);
    }
  }
  if (errors.length) {
    throw new Error(
      `Prévalidation interrompue: ${errors.length} produit(s) ne peuvent pas être synchronisés. ${errors.slice(0, 20).join(' | ')}`,
    );
  }
  return valid;
}

async function synchronize(prisma, options = {}) {
  const now = options.now ?? new Date();
  const dryRun = options.dryRun ?? hasFlag('--dry-run');
  const force = options.force ?? hasFlag('--force');
  const familyFilter = parseFamilyFilter(options.families ?? process.env.DSOLAR_CATALOG_FAMILIES);
  const apiBaseUrl = options.apiBaseUrl ?? process.env.DSOLAR_SITE_API_URL;
  const adminEmail = options.adminEmail ?? process.env.DSOLAR_SITE_ADMIN_EMAIL;
  const adminPassword = options.adminPassword ?? process.env.DSOLAR_SITE_ADMIN_PASSWORD;

  const lastRun = await prisma.auditLog.findFirst({
    where: { action: 'CATALOG_SYNC_COMPLETED', entityType: 'CatalogSync', entityId: SOURCE },
    orderBy: { createdAt: 'desc' },
    select: { createdAt: true },
  });
  if (lastRun && now.getTime() - lastRun.createdAt.getTime() < INTERVAL_MS && !force && !dryRun) {
    console.log('Synchronisation ignorée : le dernier cycle complet date de moins de 5 h 30.');
    return { skipped: true };
  }

  const [products, settings] = await Promise.all([
    readProducts(prisma, now),
    prisma.companySettings.findFirst({ orderBy: { revision: 'desc' }, select: { defaultTaxRate: true } }),
  ]);
  const scopedProducts = familyFilter ? products.filter((product) => familyFilter.has(product.family)) : products;
  if (familyFilter) console.log(`Synchronisation limitée aux familles : ${[...familyFilter].join(', ')}.`);
  const entries = await validateProducts(scopedProducts, settings?.defaultTaxRate ?? null, now);
  if (dryRun) {
    console.log(`Prévalidation réussie : ${entries.length} produit(s), aucune écriture effectuée.`);
    return { skipped: false, dryRun: true, total: entries.length };
  }

  const site = createSiteClient({ baseUrl: apiBaseUrl, email: adminEmail, password: adminPassword });
  const { acceptsTaxRate, acceptsSheets } = await site.verifySyncContract();

  const previousStates = await latestPublishedStates(
    prisma,
    entries.map((entry) => entry.id),
  );
  let published = 0;
  let deactivated = 0;
  let imageUploads = 0;
  const failures = [];

  for (const entry of entries) {
    try {
      const previous = previousStates.get(entry.id) ?? {};
      let imageSha256 = null;
      let imageUrl = null;
      if (entry.image && entry.payload.isApproved) {
        if (!ACCESSIBLE_IMAGE_MIME_TYPES.has(entry.image.mimeType)) {
          throw new Error(`Format photo non pris en charge: ${entry.image.mimeType}.`);
        }
        const image = await prisma.imageAsset.findUnique({
          where: { id: entry.image.id },
          select: { mimeType: true, data: true },
        });
        if (!image) throw new Error('La photo du produit a disparu pendant la synchronisation.');
        if (image.data.byteLength > MAX_PHOTO_BYTES) throw new Error('Photo supérieure à 2 Mio.');
        imageSha256 = createHash('sha256').update(image.data).digest('hex');
        if (previous.imageSha256 === imageSha256 && typeof previous.imageUrl === 'string') {
          imageUrl = previous.imageUrl;
        } else {
          const signature = await site.signProductImage(entry.id);
          const expectedPublicId = `erp-products/erp-product-${entry.id}`;
          if (signature.publicId !== expectedPublicId)
            throw new Error('L’API du site a renvoyé une signature photo pour un autre produit.');
          const uploaded = await uploadProductImage(Buffer.from(image.data), image.mimeType, signature);
          imageUrl = uploaded.imageUrl;
          imageUploads++;
        }
      }

      // Envoyée seulement si l’ERP en a une : le site garde sinon sa fiche actuelle.
      let sheetSha256 = null;
      let sheetUrl = null;
      if (acceptsSheets && entry.sheet && entry.payload.isApproved) {
        const sheet = await prisma.imageAsset.findUnique({
          where: { id: entry.sheet.id },
          select: { mimeType: true, data: true },
        });
        if (!sheet) throw new Error('Le PDF du produit a disparu pendant la synchronisation.');
        sheetSha256 = createHash('sha256').update(sheet.data).digest('hex');
        if (previous.sheetSha256 === sheetSha256 && typeof previous.sheetUrl === 'string') {
          sheetUrl = previous.sheetUrl;
        } else {
          const signature = await site.signProductSheet(entry.id);
          if (signature.publicId !== `erp-sheets/erp-sheet-${entry.id}`)
            throw new Error('L’API du site a renvoyé une signature PDF pour un autre produit.');
          sheetUrl = (await uploadProductImage(Buffer.from(sheet.data), sheet.mimeType, signature)).imageUrl;
        }
      }

      const payload = {
        ...entry.payload,
        ...(sheetUrl ? { pdfUrl: sheetUrl } : {}),
        // La facture du site applique ainsi la même TVA que l’ERP.
        ...(acceptsTaxRate && [0, 18].includes(entry.taxRate) ? { taxRate: entry.taxRate } : {}),
        ...(entry.payload.isApproved ? { imageUrl } : {}),
      };
      const result = await site.upsertProduct(entry.id, payload);
      if (result.id !== entry.id) throw new Error('L’API du site n’a pas conservé l’identifiant ERP stable.');

      await prisma.auditLog.create({
        data: {
          action: 'CATALOG_PRODUCT_PUBLISHED',
          entityType: 'Product',
          entityId: entry.id,
          payload: {
            source: SOURCE,
            remoteId: result.id,
            sku: entry.sku,
            priceHt: entry.priceHt,
            priceTtc: entry.payload.price,
            taxRate: entry.taxRate,
            stock: entry.payload.stock,
            wattage: entry.payload.wattage,
            imageSha256,
            imageUrl,
            sheetSha256,
            sheetUrl,
            isApproved: entry.payload.isApproved,
          },
        },
      });
      published++;
      if (!entry.payload.isApproved) deactivated++;
    } catch (error) {
      failures.push(`${entry.sku ?? entry.id}: ${error.message}`);
      console.error(`Échec synchronisation produit ${entry.sku ?? entry.id}: ${error.message}`);
    }
  }

  if (failures.length) {
    await prisma.auditLog.create({
      data: {
        action: 'CATALOG_SYNC_PARTIAL',
        entityType: 'CatalogSync',
        entityId: SOURCE,
        payload: {
          total: entries.length,
          published,
          failed: failures.length,
          imageUploads,
          examples: failures.slice(0, 20),
        },
      },
    });
    throw new Error(
      `Synchronisation incomplète: ${published}/${entries.length} produit(s) publiés; ${failures.length} échec(s). Le prochain cycle réessaiera sans créer de doublons.`,
    );
  }

  await prisma.auditLog.create({
    data: {
      action: 'CATALOG_SYNC_COMPLETED',
      entityType: 'CatalogSync',
      entityId: SOURCE,
      payload: { total: entries.length, published, deactivated, imageUploads, direction: 'ERP_TO_SITE' },
    },
  });
  console.log(
    `Synchronisation terminée : ${published} produit(s), ${deactivated} désactivation(s), ${imageUploads} photo(s) envoyée(s).`,
  );
  return { skipped: false, total: entries.length, published, deactivated, imageUploads };
}

async function main() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL Render obligatoire.');
  const prisma = new PrismaClient();
  try {
    await synchronize(prisma);
  } catch (error) {
    await prisma.auditLog
      .create({
        data: {
          action: 'CATALOG_SYNC_FAILED',
          entityType: 'CatalogSync',
          entityId: SOURCE,
          payload: { message: String(error.message ?? error).slice(0, 2_000) },
        },
      })
      .catch(() => {});
    throw error;
  } finally {
    await prisma.$disconnect();
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

module.exports = {
  ACCESSIBLE_IMAGE_MIME_TYPES,
  INTERVAL_MS,
  calculateAvailableStock,
  calculateTtcCents,
  buildSiteProduct,
  createSiteClient,
  decimalToScaledInteger,
  extractWattage,
  normalizeSiteCategory,
  expectedTaxRate,
  parseFamilyFilter,
  requestJson,
  synchronize,
  uploadProductImage,
};
