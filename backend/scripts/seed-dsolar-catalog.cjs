/* Import fidèle du catalogue public, sans inventer de stock ni de prix d'achat. */
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { PrismaClient } = require('@prisma/client');
const root = path.resolve(__dirname, '../seeds/dsolar-catalog');
const readCatalog = () => JSON.parse(fs.readFileSync(path.join(root, 'catalog.json'), 'utf8'));
const uuid = (value) => {
  const b = createHash('sha256')
    .update('dsolar-public-catalog:' + value)
    .digest()
    .subarray(0, 16);
  b[6] = (b[6] & 15) | 64;
  b[8] = (b[8] & 63) | 128;
  const h = b.toString('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
};
const quote = (s) => "'" + String(s).replaceAll("'", "''") + "'";
function statements(
  catalog = readCatalog(),
  readImage = (p) => fs.readFileSync(path.join(root, p.localImage)),
) {
  if (
    catalog.products.length !== catalog.total ||
    new Set(catalog.products.map((p) => p.id)).size !== catalog.total
  )
    throw new Error('Catalogue incomplet ou identifiants dupliqués.');
  const sql = [];
  for (const p of catalog.products) {
    const data = readImage(p);
    if (createHash('sha256').update(data).digest('hex') !== p.imageSha256)
      throw new Error('Photo modifiée : ' + p.id);
    if (!/^\d+(?:\.\d{1,2})?$/.test(p.price) || p.name.length > 200)
      throw new Error('Produit invalide : ' + p.id);
    const categoryId = uuid('category:' + p.category),
      productId = p.id;
    const taxCode = !/control box/i.test(p.name) && /(batter|panneau|régulateur|regulateur|support)/i.test(`${p.name} ${p.category}`)
      ? 'TVA-0'
      : 'TVA-18';
    const description = [
      p.description,
      p.specs?.length ? 'Spécifications :\n' + JSON.stringify(p.specs, null, 2) : '',
      p.wattage ? `Puissance publiée : ${p.wattage} W` : '',
      p.pdfUrl ? `Fiche technique : ${p.pdfUrl}` : '',
      p.category.toLowerCase() === 'kit' ? 'Présentation sur le site : prix sur devis.' : '',
    ]
      .filter(Boolean)
      .join('\n\n');
    sql.push(
      `INSERT INTO "Category" (id,code,name) VALUES (${quote(categoryId)}::uuid,${quote('WEB-' + categoryId.slice(0, 8))},${quote(p.category)}) ON CONFLICT (id) DO NOTHING`,
    );
    sql.push(
      `INSERT INTO "Product" (id,name,description,unit,active,"updatedAt","isSolarPlant","categoryId","taxRegimeId") VALUES (${quote(productId)}::uuid,${quote(p.name)},${quote(description)},'PIECE',true,now(),${p.category.toLowerCase() === 'kit'},${quote(categoryId)}::uuid,(SELECT id FROM "TaxRegime" WHERE code=${quote(taxCode)})) ON CONFLICT (id) DO NOTHING`,
    );
    sql.push(
      `INSERT INTO "ProductPrice" (id,"productId","salePrice","validFrom") SELECT ${quote(uuid('price:' + p.id))}::uuid,${quote(productId)}::uuid,${quote(p.price)}::numeric,now() WHERE NOT EXISTS (SELECT 1 FROM "ProductPrice" WHERE "productId"=${quote(productId)}::uuid AND "validTo" IS NULL) ON CONFLICT (id) DO NOTHING`,
    );
    const mime = p.localImage.endsWith('.png')
      ? 'image/png'
      : p.localImage.endsWith('.webp')
        ? 'image/webp'
        : 'image/jpeg';
    sql.push(
      `INSERT INTO "ImageAsset" (id,kind,"productId","mimeType",data) VALUES (${quote(uuid('photo:' + p.id))}::uuid,'PRODUCT_PHOTO',${quote(productId)}::uuid,${quote(mime)},decode(${quote(data.toString('hex'))},'hex')) ON CONFLICT (id) DO NOTHING`,
    );
  }
  return sql;
}
async function main() {
  const catalog = readCatalog();
  const sql = statements(catalog);
  if (process.argv.includes('--sql')) {
    process.stdout.write(JSON.stringify(sql));
    return;
  }
  if (process.argv.includes('--check')) {
    console.log(`${catalog.total} produits et photos vérifiés.`);
    return;
  }
  if (!process.argv.includes('--apply'))
    throw new Error('Utilisez --check ou --apply avec CATALOG_DATABASE_URL explicite.');
  if (!process.env.CATALOG_DATABASE_URL)
    throw new Error('CATALOG_DATABASE_URL obligatoire : choisir explicitement la base.');
  const prisma = new PrismaClient({ datasources: { db: { url: process.env.CATALOG_DATABASE_URL } } });
  try {
    await prisma.$transaction(
      async (tx) => {
        for (const statement of sql) await tx.$executeRawUnsafe(statement);
      },
      { timeout: 120000 },
    );
    console.log(`${catalog.total} produits importés. Les données existantes ne sont pas écrasées.`);
  } finally {
    await prisma.$disconnect();
  }
}
if (require.main === module)
  main().catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
module.exports = { statements };
