/* Job Render : nouveaux produits uniquement, toutes les 48 h après un succès. */
const { createHash } = require('node:crypto');
const { PrismaClient } = require('@prisma/client');
const { statements } = require('./seed-dsolar-catalog.cjs');
const API = 'https://solaire-1ol9.onrender.com/api/products';
const SOURCE = 'dsolar-public-catalog';
const INTERVAL = 48 * 60 * 60 * 1000;
async function download(url, limit) {
  const response = await fetch(url, { signal: AbortSignal.timeout(60000), redirect: 'error' });
  if (!response.ok) throw new Error(`Source HTTP ${response.status}`);
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > limit) throw new Error('Réponse source trop volumineuse.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
function validate(p) {
  if (
    !p ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(p.id) ||
    typeof p.name !== 'string' ||
    !p.name.trim() ||
    p.name.length > 200 ||
    typeof p.description !== 'string' ||
    p.description.length > 200000 ||
    typeof p.category !== 'string' ||
    !p.category.trim() ||
    p.category.length > 200 ||
    !/^\d{1,16}(?:\.\d{1,2})?$/.test(String(p.price)) ||
    (p.isApproved !== undefined && p.isApproved !== true)
  )
    throw new Error('Fiche produit source invalide.');
  const url = new URL(p.imageUrl);
  if (
    url.protocol !== 'https:' ||
    url.hostname !== 'res.cloudinary.com' ||
    url.username ||
    url.password ||
    !url.pathname.includes('/image/upload/')
  )
    throw new Error('Photo source hors hébergeur autorisé.');
  if (p.pdfUrl && (typeof p.pdfUrl !== 'string' || !p.pdfUrl.startsWith('https://')))
    throw new Error('Lien PDF invalide.');
  return { ...p, price: String(p.price) };
}
async function readProducts() {
  const products = [];
  let total;
  for (let page = 1; page <= 100; page++) {
    const value = JSON.parse((await download(`${API}?limit=100&page=${page}`, 20000000)).toString());
    if (
      !Array.isArray(value.data) ||
      !Number.isInteger(value.meta?.total) ||
      value.meta.total < 0 ||
      !Number.isInteger(value.meta?.totalPages) ||
      value.meta.totalPages > 100 ||
      value.meta.page !== page
    )
      throw new Error('Pagination source invalide.');
    if (total !== undefined && total !== value.meta.total)
      throw new Error('Catalogue modifié pendant la lecture : réessayer.');
    total = value.meta.total;
    products.push(...value.data.map(validate));
    if (page >= value.meta.totalPages) break;
  }
  if (products.length !== total || new Set(products.map((p) => p.id)).size !== total)
    throw new Error('Catalogue source incomplet ou dupliqué.');
  return products;
}
async function readPhoto(product) {
  const url = new URL(product.imageUrl);
  // Cloudinary fournit une copie PNG de la même photo, compatible avec ImageAsset.
  url.pathname = url.pathname.replace('/image/upload/', '/image/upload/f_png/');
  const data = await download(url, 5000000);
  if (!data.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')))
    throw new Error('Photo PNG invalide.');
  return { data, localImage: 'photo.png', imageSha256: createHash('sha256').update(data).digest('hex') };
}
async function synchronize(prisma) {
  const last = await prisma.auditLog.findFirst({
    where: { action: 'CATALOG_SYNC_COMPLETED', entityType: 'CatalogSync', entityId: SOURCE },
    orderBy: { createdAt: 'desc' },
  });
  if (last && Date.now() - last.createdAt.getTime() < INTERVAL && !process.argv.includes('--force')) {
    console.log('Synchronisation non échue : moins de 48 heures depuis le dernier succès.');
    return;
  }
  const products = await readProducts();
  let added = 0;
  for (const product of products) {
    if (await prisma.product.findUnique({ where: { id: product.id }, select: { id: true } })) continue;
    const photo = await readPhoto(product);
    const sql = statements({ total: 1, products: [{ ...product, ...photo }] }, () => photo.data);
    const inserted = await prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${SOURCE}))`;
        if (await tx.product.findUnique({ where: { id: product.id }, select: { id: true } })) return false;
        for (const statement of sql) await tx.$executeRawUnsafe(statement);
        await tx.auditLog.create({
          data: {
            action: 'CATALOG_PRODUCT_IMPORTED',
            entityType: 'Product',
            entityId: product.id,
            payload: {
              source: API,
              sourceId: product.id,
              publishedPrice: product.price,
              photoSha256: photo.imageSha256,
            },
          },
        });
        return true;
      },
      { timeout: 60000 },
    );
    if (inserted) added++;
  }
  await prisma.auditLog.create({
    data: {
      action: 'CATALOG_SYNC_COMPLETED',
      entityType: 'CatalogSync',
      entityId: SOURCE,
      payload: { source: API, total: products.length, added },
    },
  });
  console.log(`Catalogue vérifié : ${products.length} produits, ${added} ajout(s).`);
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
          payload: { message: error.message.slice(0, 300) },
        },
      })
      .catch(() => {});
    throw error;
  } finally {
    await prisma.$disconnect();
  }
}
if (require.main === module)
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
module.exports = { validate, readProducts, readPhoto, synchronize };
