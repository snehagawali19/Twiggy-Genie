import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { demoCatalog } from '@twiggy/shared/demo-data';
import { normalizeCatalog, parseCsv, readCatalogSource } from '@twiggy/database/importer';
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
test('challenge field names and missing fish tags are normalized safely', () => {
  const restaurant = { id: 'R001', name: 'Sample', city: 'Bengaluru', cuisine: 'Seafood', rating: 4.5, lat: 12.97, lng: 77.59, is_open: true };
  const dish = { id: 'D0001', restaurant_id: 'R001', name: 'Fish Fry', veg_type: 'nonveg', jain_friendly: false, spice_level: 3, allergens: [], price: 200, prep_minutes: 15, rating: 4.5 };
  const catalog = normalizeCatalog([restaurant], [dish, { ...dish, id: 'D0002', name: 'Egg Rice', veg_type: 'egg', allergens: ['tree_nut'] }]);
  assert.ok(catalog.dishes[0].allergens.includes('fish'));
  assert.equal(catalog.dishes[1].diet, 'non-veg');
  assert.ok(catalog.dishes[1].allergens.includes('eggs'));
  assert.ok(catalog.dishes[1].allergens.includes('tree_nuts'));
});
test('supplied challenge catalog imports with preserved IDs and complete counts', () => {
  const catalog = readCatalogSource(fileURLToPath(new URL('../../../data/challenge/', import.meta.url)));
  assert.equal(catalog.restaurants.length, 120);
  assert.equal(catalog.dishes.length, 3000);
  assert.equal(catalog.restaurants[0].id, 'R001');
  assert.equal(catalog.dishes[0].id, 'D0001');
  assert.ok(catalog.dishes.some(d => d.name === 'Fish Fry' && d.allergens.includes('fish')));
});
