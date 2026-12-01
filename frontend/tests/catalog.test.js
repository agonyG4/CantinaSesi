import assert from 'node:assert/strict';
import test from 'node:test';

import { loadCategories, loadProducts, nameCategories } from '../lib/catalog.js';
import { parsePriceInput } from '../lib/format.js';

test('an empty API catalog does not revive unavailable snapshot products', async (t) => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (path) => {
    calls.push(path);
    return Response.json({ items: [] });
  });
  assert.deepEqual(await loadProducts(), []);
  assert.deepEqual(calls, ['/api/v1/products']);
});

test('new and renamed categories use the names the server supplies', async (t) => {
  t.mock.method(globalThis, 'fetch', async (path) => {
    assert.equal(path, '/api/v1/categories');
    return Response.json({ items: [
      { id: 'category_snacks', name: 'Salgados' },
      { id: 'category_123', name: 'Combos da semana' },
    ] });
  });
  const categories = await loadCategories({ strict: true });
  const products = nameCategories([{ categoryId: 'snacks' }, { categoryId: '123' }], categories);
  assert.deepEqual(products.map((product) => product.category), ['Salgados', 'Combos da semana']);
  assert.equal(categories[1].apiId, 'category_123');
});

test('catalog prices accept decimal currency and reject invalid or zero prices', () => {
  assert.equal(parsePriceInput('8,50'), 850);
  assert.equal(parsePriceInput('1.200,50'), 120050);
  assert.equal(parsePriceInput('1e2'), null);
  assert.equal(parsePriceInput('0,00'), null);
});
