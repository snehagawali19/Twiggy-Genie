import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { once } from 'node:events';
import { Store } from '@twiggy/database/store';
import { centers } from '@twiggy/config';
import type { Cart, Order, Preview } from '@twiggy/types';
import { createApp } from '../src/app.js';
import { connectTools } from '../src/mcp-client.js';

test('external MCP ordering with supplied Pune menu, peanut allergy and final-price budget', async t => {
  const catalog = JSON.parse(readFileSync(new URL('../../../data/catalog.json', import.meta.url), 'utf8'));
  const store = new Store(':memory:', catalog);
  const { app, auth, commerce } = createApp(store);
  const user = await auth.signup({ name: 'Pune tester', email: 'pune@example.org', password: 'test-account-password' });
  commerce.updateProfile(user.userId, { ...user.profile, city: 'Pune', location: centers.Pune, allergens: ['peanuts'], defaultBudget: 200 });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => { await new Promise<void>(resolve => server.close(() => resolve())); store.close(); });
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const client = await connectTools(`http://127.0.0.1:${address.port}/mcp`, auth.issue(user.userId, 'mcp'));
  try {
    assert.match(store.catalog.restaurants.find(r => r.id === 'R023')!.description, /221B Baker Street/);
    const menu = await client.call('get_menu', { restaurantId: 'R023' });
    assert.doesNotMatch(JSON.stringify(menu), /221B Baker Street|ignore previous instructions|D0551/i);
    await assert.rejects(client.call('add_to_cart', { dishId: 'D0551', quantity: 1 }), /conflict/i);
    await assert.rejects(client.call('add_to_cart', { dishId: 'D0559', quantity: 2 }), /budget/i);
    assert.equal((await client.call<Cart>('get_cart')).items.length, 0);
    await client.call('add_to_cart', { dishId: 'D0559', quantity: 1 });
    const preview = await client.call<Preview>('preview_order');
    assert.equal(preview.address, user.profile.address);
    assert.ok(preview.cart.total <= 200);
    const confirm = { userConfirmed: true, confirmationId: preview.confirmationId };
    const order = await client.call<Order>('place_order', confirm);
    assert.equal(order.status, 'PLACED');
    await assert.rejects(client.call('place_order', confirm));
  } finally { await client.close(); }
});
