import { existsSync } from 'node:fs';
if (existsSync('.env')) process.loadEnvFile('.env');
const { createApp } = await import('./app.js');
const { app, store } = createApp();
const port = Number(process.env.PORT || 3001), host = process.env.HOST || '127.0.0.1';
const server = app.listen(port, host, () => console.log(`Twiggy API + MCP: http://${host}:${port} | ${store.catalog.source} | agent: ${process.env.AGENT_MODE || 'demo'}`));
function shutdown() { server.close(() => { store.close(); process.exit(0); }); setTimeout(() => process.exit(1), 5000).unref(); }
process.on('SIGINT', shutdown); process.on('SIGTERM', shutdown);
