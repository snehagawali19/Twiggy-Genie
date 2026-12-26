import express, { type Request, type Response, type NextFunction } from 'express';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';
import { Store } from '@twiggy/database/store';
import { Auth } from './auth.js';
import { Commerce } from './commerce.js';
import { Genie } from './agent.js';
import { AppError, requireThat } from './errors.js';
import { createMcpServer, toolDefinitions } from './tools.js';

export function createApp(store = new Store(), options: { rateLimit?: boolean } = {}) {
  const app = express(), auth = new Auth(store), commerce = new Commerce(store), genie = new Genie(commerce);
  const tools = toolDefinitions(commerce), busy = new Set<string>();
  const origin = process.env.APP_ORIGIN || 'http://localhost:5173';
  const allowedOrigins = new Set([origin, ...(process.env.NODE_ENV === 'production' ? [] : ['http://127.0.0.1:5173', 'http://localhost:3001', 'http://127.0.0.1:3001'])]);
  const allowedHosts = new Set(['localhost', '127.0.0.1', '[::1]', new URL(origin).hostname]);
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    if (!allowedHosts.has(req.hostname)) return res.status(403).json({ error: 'Unrecognized host.' });
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; font-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'");
    if (req.path.startsWith('/api') || req.path.startsWith('/mcp')) res.setHeader('Cache-Control', 'no-store');
    const incoming = req.headers.origin;
    if (incoming && !allowedOrigins.has(incoming)) return res.status(403).json({ error: 'Origin is not allowed.' });
    if (incoming) { res.setHeader('Access-Control-Allow-Origin', incoming); res.setHeader('Vary', 'Origin'); res.setHeader('Access-Control-Allow-Credentials', 'true'); }
    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, MCP-Protocol-Version, MCP-Session-Id');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS'); res.sendStatus(204); return;
    }
    next();
  });
  app.use(express.json({ limit: '32kb' }));
  const requests = new Map<string, { count: number; expires: number }>();
  app.use((req, res, next) => {
    if (options.rateLimit === false || (!req.path.startsWith('/api') && !req.path.startsWith('/mcp'))) return next();
    const authRoute = /\/auth\/(login|signup)/.test(req.path), key = `${req.ip}:${authRoute ? 'auth' : 'api'}`;
    const now = Date.now();
    for (const [k, v] of requests) if (v.expires < now) requests.delete(k);
    const entry = requests.get(key) ?? { count: 0, expires: now + (authRoute ? 900000 : 60000) }; entry.count++; requests.set(key, entry);
    if (entry.count > (authRoute ? 20 : 300)) { res.setHeader('Retry-After', Math.ceil((entry.expires - now) / 1000)); return res.status(429).json({ error: 'Too many requests. Please try again shortly.' }); }
    next();
  });
  function token(req: Request) {
    const bearer = req.headers.authorization?.match(/^Bearer (.+)$/i)?.[1];
    if (bearer) return bearer;
    return req.headers.cookie?.split(';').map(v => v.trim()).find(v => v.startsWith('twiggy_session='))?.slice(15);
  }
  const authenticated = (req: Request, res: Response, next: NextFunction) => {
    const raw = token(req), session = auth.resolve(raw);
    if (!session) { res.setHeader('WWW-Authenticate', 'Bearer realm="Twiggy"'); return res.status(401).json({ error: 'Please sign in.', code: 'UNAUTHENTICATED' }); }
    res.locals.userId = session.user_id; res.locals.token = raw; res.locals.kind = session.kind; next();
  };
  function cookie(res: Response, value: string, maxAge = 86400000) { res.cookie('twiggy_session', value, { httpOnly: true, sameSite: 'strict', secure: process.env.NODE_ENV === 'production', maxAge, path: '/' }); }
  app.get('/api/health', (_req, res) => res.json({ ok: true, catalog: store.catalog.source, restaurants: store.catalog.restaurants.length, dishes: store.catalog.dishes.length, agentMode: process.env.AGENT_MODE === 'llm' ? 'llm' : 'demo' }));
  app.post('/api/auth/signup', async (req, res) => { const result = await auth.signup(req.body); cookie(res, result.token); res.status(201).json({ userId: result.userId, profile: result.profile }); });
  app.post('/api/auth/login', async (req, res) => { const result = await auth.login(req.body); cookie(res, result.token); res.json({ userId: result.userId, profile: result.profile }); });
  app.post('/api/auth/logout', authenticated, (_req, res) => { auth.revoke(res.locals.token); cookie(res, '', 0); res.json({ ok: true }); });
  app.use('/api', (req, res, next) => req.path.startsWith('/auth/') || req.path === '/health' ? next() : authenticated(req, res, next));
  app.get('/api/me', (_req, res) => res.json({ userId: res.locals.userId, profile: commerce.profile(res.locals.userId) }));
  app.put('/api/profile', (req, res) => res.json(commerce.updateProfile(res.locals.userId, req.body)));
  app.post('/api/auth/mcp-token', authenticated, (_req, res) => {
    requireThat(res.locals.kind === 'session', 'SESSION_REQUIRED', 'Sign in to create a token.', 403);
    res.json({ token: auth.issue(res.locals.userId, 'mcp'), expiresInDays: 7 });
  });
  app.delete('/api/auth/mcp-token', authenticated, (_req, res) => { auth.revokeMcp(res.locals.userId); res.json({ ok: true }); });
  app.get('/api/restaurants', (req, res) => res.json(commerce.restaurants(res.locals.userId, queryNumbers(req.query))));
  app.get('/api/dishes', (req, res) => res.json(commerce.search(res.locals.userId, queryNumbers(req.query))));
  app.get('/api/restaurants/:id/menu', (req, res) => res.json(commerce.menu(res.locals.userId, String(req.params.id))));
  app.get('/api/cart', (_req, res) => res.json(commerce.cart(res.locals.userId)));
  app.get('/api/orders', (_req, res) => res.json(commerce.orders(res.locals.userId)));
  app.get('/api/orders/:id', (req, res) => res.json(commerce.order(res.locals.userId, String(req.params.id))));
  app.post('/api/tools/:name', async (req, res) => {
    const tool = tools[String(req.params.name)]; requireThat(tool, 'NOT_FOUND', 'Tool not found.', 404);
    res.json(tool.output.parse(await tool.run(res.locals.userId, req.body)));
  });
  app.get('/api/events', (req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    let previous = '';
    const send = () => {
      if (!auth.resolve(res.locals.token)) { res.end(); return; }
      const value = JSON.stringify(commerce.orders(res.locals.userId));
      if (value !== previous) { res.write(`event: orders\ndata: ${value}\n\n`); previous = value; }
      else res.write(': heartbeat\n\n');
    };
    send(); const interval = setInterval(send, 2000); res.on('close', () => clearInterval(interval));
  });
  app.post('/api/chat', async (req, res) => {
    const { message } = z.object({ message: z.string().trim().min(1).max(2000) }).parse(req.body);
    const userId = res.locals.userId as string;
    requireThat(!busy.has(userId), 'CHAT_BUSY', 'Please wait for your current message to finish.', 409);
    busy.add(userId);
    res.writeHead(200, { 'Content-Type': 'text/event-stream', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    const heartbeat = setInterval(() => { if (!res.destroyed) res.write(': heartbeat\n\n'); }, 10000);
    try {
      const mcpUrl = `http://127.0.0.1:${req.socket.localPort}/mcp`;
      await genie.turn(userId, res.locals.token, mcpUrl, message, event => { if (!res.destroyed) res.write(`data: ${JSON.stringify(event)}\n\n`); });
    } finally { clearInterval(heartbeat); busy.delete(userId); res.end(); }
  });
  app.post('/mcp', authenticated, async (req, res) => {
    requireThat(req.headers.authorization?.startsWith('Bearer '), 'BEARER_REQUIRED', 'Use a Bearer token for MCP.', 401);
    const server = createMcpServer(commerce, res.locals.userId);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on('close', () => { void transport.close(); void server.close(); });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  });
  app.all('/mcp', authenticated, (_req, res) => { res.setHeader('Allow', 'POST'); res.status(405).json({ error: 'Stateless Streamable HTTP uses POST.' }); });
  if (existsSync(resolve('dist/index.html'))) {
    app.use(express.static(resolve('dist')));
    app.get('/{*path}', (req, res, next) => req.path.startsWith('/api/') ? next() : res.sendFile(resolve('dist/index.html')));
  }
  app.use((_req, res) => res.status(404).json({ error: 'Not found.' }));
  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (res.headersSent) { res.end(); return; }
    if (error instanceof z.ZodError) { res.status(400).json({ error: error.issues.map(i => `${i.path.join('.')}: ${i.message}`).join('; '), code: 'INVALID_INPUT' }); return; }
    if (error instanceof AppError) { res.status(error.status).json({ error: error.message, code: error.code }); return; }
    if (error instanceof SyntaxError) { res.status(400).json({ error: 'Invalid JSON body.' }); return; }
    console.error('Request failed:', error instanceof Error ? error.message : 'Unknown error');
    res.status(500).json({ error: 'Something went wrong. Please try again.' });
  });
  return { app, auth, commerce, genie, store };
}
function queryNumbers(query: Request['query']) {
  const result: Record<string, unknown> = { ...query };
  for (const key of ['maxPrice', 'maxEta', 'minRating', 'minSpice', 'maxSpice', 'limit']) if (typeof result[key] === 'string') result[key] = Number(result[key]);
  if (typeof result.excludeAllergens === 'string') result.excludeAllergens = result.excludeAllergens.split(',');
  return result;
}
