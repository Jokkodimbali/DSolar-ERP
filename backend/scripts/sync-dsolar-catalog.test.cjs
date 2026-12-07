const { test } = require('node:test');
const assert = require('node:assert/strict');
const { validate, synchronize } = require('./sync-dsolar-catalog.cjs');
const product = require('../seeds/dsolar-catalog/catalog.json').products[0];
test('refuse un prix invalide et une photo externe', () => {
  assert.throws(() => validate({ ...product, price: '-1' }));
  assert.throws(() => validate({ ...product, imageUrl: 'http://127.0.0.1/photo' }));
  assert.equal(validate(product).id, product.id);
});
test('ne consulte pas la source avant le délai de 48 heures', async () => {
  await synchronize({ auditLog: { findFirst: async () => ({ createdAt: new Date() }) } });
});
