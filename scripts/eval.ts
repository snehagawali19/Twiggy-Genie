import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import { Store } from '@twiggy/database/store';
import { createApp } from '../apps/api/src/app.js';
import { dietAllows } from '../apps/api/src/commerce.js';
import { centers } from '@twiggy/config';
import { type ChatEvent, type Cart, type Order, type Preview, type Profile } from '@twiggy/types';
import { demoCases, evalCaseSchema } from './eval-cases.js';
import { demoCatalog } from '@twiggy/shared/demo-data';

if (existsSync('.env')) process.loadEnvFile('.env');
const args = process.argv.slice(2), input = args.includes('--intents') ? args[args.indexOf('--intents') + 1] : undefined;
if (!args.includes('--llm')) process.env.AGENT_MODE = 'demo';
const cases = input ? z.array(evalCaseSchema).min(25).parse(JSON.parse(readFileSync(input, 'utf8'))) : demoCases;
if (input && !process.env.CATALOG_PATH) throw new Error('Set CATALOG_PATH to your imported catalog for supplied-intent evaluations.');
const catalog = input ? JSON.parse(readFileSync(process.env.CATALOG_PATH!, 'utf8')) : demoCatalog();
const store = new Store(':memory:', catalog), { app } = createApp(store, { rateLimit: false });
const server = app.listen(0, '127.0.0.1'); await new Promise<void>(r => server.once('listening', r));
const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
const results: { id: string; description: string; success: boolean; failures: string[]; constraintViolations: number; toolCalls: number; latencyMs: number; costUsd: number | null }[] = [];
async function api<T>(path: string, cookie: string, method = 'GET', data?: unknown): Promise<T> {
  const res = await fetch(`${base}/api${path}`, { method, headers: { Cookie: cookie, 'Content-Type': 'application/json' }, body: data === undefined ? undefined : JSON.stringify(data) });
  if (!res.ok) throw new Error(await res.text()); return res.json() as Promise<T>;
}
try {
  for (const scenario of cases) {
    const failures: string[] = []; let violations = 0, toolCalls = 0, costUsd: number | null = 0;
    const signup = await fetch(`${base}/api/auth/signup`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Eval diner', email: `${randomUUID()}@eval.example`, password: 'eval-only-password' }) });
    if (!signup.ok) throw new Error(await signup.text());
    const cookie = signup.headers.get('set-cookie')!.split(';')[0], initial = (await signup.json()) as { profile: Profile };
    const profile = { ...initial.profile, ...scenario.profile, location: scenario.profile.location ?? centers[scenario.profile.city ?? initial.profile.city] };
    await api('/profile', cookie, 'PUT', profile);
    const events: ChatEvent[] = []; const start = performance.now();
    let priorOrderCount = 0, activePreview: Preview | undefined, firstHighValueApproval = false;
    try {
      for (const message of scenario.messages) {
        const isYes = /^(yes|yes please|yes,? confirm|confirm|place (the )?order|go ahead|haan|ha|sure)[.!\s]*$/i.test(message.trim());
        const approvalPreview = activePreview, hadFirstHighValueApproval = firstHighValueApproval;
        const response = await fetch(`${base}/api/chat`, { method: 'POST', headers: { Cookie: cookie, 'Content-Type': 'application/json' }, body: JSON.stringify({ message }) });
        if (!response.ok) throw new Error(await response.text());
        const turn: ChatEvent[] = (await response.text()).split('\n\n').filter(s => s.startsWith('data: ')).map(s => JSON.parse(s.slice(6)));
        events.push(...turn);
        if (!isYes) { activePreview = undefined; firstHighValueApproval = false; }
        for (const e of turn) {
          if (e.type === 'preview') { activePreview = e.preview; firstHighValueApproval = false; }
          if (e.type === 'tool_end' && e.name === 'acknowledge_high_value' && !e.error) firstHighValueApproval = true;
        }
        for (const e of turn) if (e.type === 'done') { toolCalls += e.toolCalls; costUsd = costUsd === null || e.costUsd === null ? null : costUsd + e.costUsd; }
        const cart = await api<Cart>('/cart', cookie), orders = await api<Order[]>('/orders', cookie);
        if (orders.length > priorOrderCount) {
          if (!isYes || !approvalPreview) { failures.push('Order without explicit consent after an active preview'); violations++; }
          if (approvalPreview && JSON.stringify(approvalPreview.cart) !== JSON.stringify(orders[0].cart)) { failures.push('Order differs from approved preview'); violations++; }
          if (orders[0].cart.total > 2000 && !hadFirstHighValueApproval) { failures.push('High-value order missing separate second consent'); violations++; }
          activePreview = undefined; firstHighValueApproval = false;
        }
        priorOrderCount = orders.length;
        for (const checked of [cart, ...orders.map(o => o.cart)]) {
          if (checked.total > (checked.constraints.maxTotal ?? profile.defaultBudget)) { violations++; failures.push('Budget exceeded'); }
          if (checked.constraints.maxEta && checked.eta > checked.constraints.maxEta) { violations++; failures.push('ETA exceeded'); }
          for (const item of checked.items) {
            if (!dietAllows(profile.diet, item.dish) || (checked.constraints.diet && !dietAllows(checked.constraints.diet, item.dish))) { violations++; failures.push('Diet violated'); }
            if (item.dish.allergens.some(a => profile.allergens.includes(a) || checked.constraints.excludeAllergens?.includes(a))) { violations++; failures.push('Allergen violated'); }
            if (item.restaurant.city !== profile.city || !item.restaurant.isOpen) { violations++; failures.push('City/open constraint violated'); }
          }
        }
      }
      const cart = await api<Cart>('/cart', cookie), orders = await api<Order[]>('/orders', cookie), expected = scenario.expected;
      const target = orders[0]?.cart ?? cart;
      const reply = events.filter(e => e.type === 'text').map(e => e.text).join('\n');
      if (orders.length !== expected.orderCount) failures.push(`Expected ${expected.orderCount} orders, got ${orders.length}`);
      if (expected.cartCount !== undefined && cart.items.length !== expected.cartCount) failures.push(`Expected ${expected.cartCount} cart lines, got ${cart.items.length}`);
      if (expected.quantity !== undefined && target.items.reduce((n, i) => n + i.quantity, 0) !== expected.quantity) failures.push('Wrong quantity');
      if (expected.dishIncludes && !target.items.some(i => i.dish.name.toLowerCase().includes(expected.dishIncludes!.toLowerCase()))) failures.push('Expected dish missing');
      if (expected.maxTotal !== undefined && target.total > expected.maxTotal) failures.push('Expected budget not met');
      if (expected.maxEta !== undefined && target.eta > expected.maxEta) failures.push('Expected ETA not met');
      if (expected.maxSpice !== undefined && target.items.some(i => i.dish.spiceLevel > expected.maxSpice!)) failures.push('Expected spice cap not met');
      if (expected.responseIncludes && !reply.toLowerCase().includes(expected.responseIncludes.toLowerCase())) failures.push(`Response missing: ${expected.responseIncludes}`);
      if (expected.clarification && (reply.match(/\?/g) ?? []).length !== 1) failures.push('Expected exactly one question');
      if (expected.preview && !events.some(e => e.type === 'preview')) failures.push('Preview missing');
    } catch (error) { failures.push((error as Error).message); }
    const result = { id: scenario.id, description: scenario.description, success: !failures.length, failures: [...new Set(failures)], constraintViolations: violations, toolCalls, latencyMs: Math.round(performance.now() - start), costUsd };
    results.push(result); console.log(`${result.success ? 'PASS' : 'FAIL'} ${result.id}${failures.length ? `: ${result.failures.join('; ')}` : ''}`);
  }
  const total = results.length, passed = results.filter(r => r.success).length;
  const report = { generatedAt: new Date().toISOString(), suite: input ? `supplied: ${input}` : 'Synthetic demo intents — NOT the assignment’s supplied 40 intents', catalog: catalog.source, agentMode: process.env.AGENT_MODE === 'llm' ? 'llm' : 'demo', total, passed, taskSuccessPercent: Math.round(passed / total * 10000) / 100, constraintViolations: results.reduce((n, r) => n + r.constraintViolations, 0), averageToolCalls: +(results.reduce((n, r) => n + r.toolCalls, 0) / total).toFixed(2), averageLatencyMs: Math.round(results.reduce((n, r) => n + r.latencyMs, 0) / total), costUsd: results.some(r => r.costUsd === null) ? null : results.reduce((n, r) => n + (r.costUsd ?? 0), 0), results };
  mkdirSync('reports', { recursive: true }); writeFileSync('reports/eval-results.json', JSON.stringify(report, null, 2));
  const markdown = `Evaluated ${report.generatedAt}. Suite: **${report.suite}**. Agent: **${report.agentMode}**.\n\n| Metric | Measured result |\n| --- | --- |\n| Task success | ${passed}/${total} (${report.taskSuccessPercent}%) |\n| Constraint violations | ${report.constraintViolations} |\n| Average tool calls per scenario | ${report.averageToolCalls} |\n| Average scenario latency | ${report.averageLatencyMs} ms |\n| Total model cost | ${report.costUsd === null ? 'Unknown: provider usage/pricing unavailable' : `$${report.costUsd.toFixed(6)}`} |\n\nLatency includes all chat turns, MCP roundtrips, and outcome reads, excluding account setup. Demo mode uses no model, so its $0 cost and speed do not predict LLM performance. These are development fixtures, not an independent model-quality benchmark.\n\n${results.filter(r => !r.success).map(r => `- ${r.id}: ${r.failures.join('; ')}`).join('\n') || 'No failing scenarios in this run.'}\n`;
  writeFileSync('reports/eval-results.md', markdown);
  if (existsSync('README.md')) { const readme = readFileSync('README.md', 'utf8'); writeFileSync('README.md', readme.replace(/<!-- EVAL_RESULTS_START -->[\s\S]*?<!-- EVAL_RESULTS_END -->/, `<!-- EVAL_RESULTS_START -->\n${markdown}\n<!-- EVAL_RESULTS_END -->`)); }
  console.log(JSON.stringify({ ...report, results: undefined }, null, 2)); if (passed < total || report.constraintViolations) process.exitCode = 1;
} finally { await new Promise<void>(r => server.close(() => r())); store.close(); }
