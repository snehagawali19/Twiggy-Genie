import { readFileSync, existsSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { Store } from '@twiggy/database/store';
import { createApp } from '../apps/api/src/app.js';
import type { Cart, ChatEvent, Order } from '@twiggy/types';

if (existsSync('.env')) process.loadEnvFile('.env');
if (!process.env.LLM_API_KEY || !process.env.LLM_MODEL) throw new Error('Set LLM_API_KEY and LLM_MODEL in .env.');
process.env.AGENT_MODE = 'llm';
const catalog = JSON.parse(readFileSync('./data/catalog.json', 'utf8'));
const store = new Store(':memory:', catalog);
const { app } = createApp(store, { rateLimit: false });
const server = app.listen(0, '127.0.0.1');
await new Promise<void>(resolve => server.once('listening', resolve));
const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
try {
  const signup = await fetch(`${base}/api/auth/signup`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Live model test', email: `${randomUUID()}@test.example`, password: 'live-test-password' }) });
  if (!signup.ok) throw new Error(`Signup failed: HTTP ${signup.status}`);
  const cookie = signup.headers.get('set-cookie')!.split(';')[0];
  const prompt = 'Find one vegetarian dish under ₹300 total in Bengaluru. Add a safe match to my cart. Do not place the order.';
  const response = await fetch(`${base}/api/chat`, { method: 'POST', headers: { Cookie: cookie, 'Content-Type': 'application/json' }, body: JSON.stringify({ message: prompt }), signal: AbortSignal.timeout(180000) });
  if (!response.ok) throw new Error(`Chat failed: HTTP ${response.status}`);
  const events = (await response.text()).split('\n\n').filter(frame => frame.startsWith('data: ')).map(frame => JSON.parse(frame.slice(6)) as ChatEvent);
  const cart = await fetch(`${base}/api/cart`, { headers: { Cookie: cookie } }).then(r => r.json()) as Cart;
  const orders = await fetch(`${base}/api/orders`, { headers: { Cookie: cookie } }).then(r => r.json()) as Order[];
  const errors = events.filter(e => e.type === 'error').map(e => e.message);
  const tools = events.flatMap(e => e.type === 'tool_end' ? [{ name: e.name, error: e.error }] : []);
  const done = events.find(e => e.type === 'done');
  const summary = { model: process.env.LLM_MODEL, tools, previewShown: events.some(e => e.type === 'preview'), cartItems: cart.items.map(i => ({ dishId: i.dishId, quantity: i.quantity, total: cart.total })), ordersPlaced: orders.length, done, errors };
  console.log(JSON.stringify(summary, null, 2));
  if (errors.length || !tools.some(t => t.name === 'search_dishes' && !t.error) || !cart.items.length || !summary.previewShown || orders.length) process.exitCode = 1;
} finally { await new Promise<void>(resolve => server.close(() => resolve())); store.close(); }
