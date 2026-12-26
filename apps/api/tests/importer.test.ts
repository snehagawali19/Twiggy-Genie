import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoCatalog } from '@twiggy/shared/demo-data';
import { normalizeCatalog, parseCsv } from '@twiggy/database/importer';
test('CSV handles quotes, commas, multiline fields, and escaped quotes', () => {
  assert.deepEqual(parseCsv('id,name,description\r\n1,"Rice, dal","A ""great""\nmeal"\r\n'), [{ id: '1', name: 'Rice, dal', description: 'A "great"\nmeal' }]);
  assert.throws(() => parseCsv('id,name\n1,"broken'), /Unclosed/);
});
test('canonical JSON roundtrips through the importer', () => {
  const demo = demoCatalog(); const catalog = normalizeCatalog(demo.restaurants, demo.dishes);
  assert.equal(catalog.restaurants.length, 36); assert.equal(catalog.dishes.length, 180); assert.equal(catalog.source, 'imported-dataset');
});
test('importer rejects unknown or missing allergy data, bad references, and contradictory diets', () => {
  const demo = demoCatalog();
  assert.throws(() => normalizeCatalog(demo.restaurants, [{ ...demo.dishes[0], allergens: ['unknown allergen'] }]), /Dish row/);
  assert.throws(() => normalizeCatalog(demo.restaurants, [{ ...demo.dishes[0], allergens: undefined }]), /Missing allergens/);
  assert.throws(() => normalizeCatalog(demo.restaurants, [{ ...demo.dishes[0], restaurantId: 'missing' }]), /unknown restaurant/);
  assert.throws(() => normalizeCatalog(demo.restaurants, [{ ...demo.dishes[0], diet: 'non-veg', jainFriendly: true }]), /Inconsistent/);
});
