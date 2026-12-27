import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { z } from 'zod';
import { restaurantSchema, dishSchema } from '@twiggy/validation';
import { type Catalog } from '@twiggy/types';
import { demoCatalog } from '@twiggy/shared/demo-data';

export class Store {
  db: DatabaseSync;
  catalog: Catalog;
  constructor(path = process.env.DATABASE_PATH || './data/twiggy.sqlite', catalog?: Catalog) {
    if (path !== ':memory:') mkdirSync(dirname(resolve(path)), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, password TEXT NOT NULL, profile TEXT NOT NULL, profile_version INTEGER NOT NULL DEFAULT 1);
      CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), expires INTEGER NOT NULL, kind TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS carts (user_id TEXT PRIMARY KEY REFERENCES users(id), version INTEGER NOT NULL DEFAULT 1, lines TEXT NOT NULL DEFAULT '[]', constraints_json TEXT NOT NULL DEFAULT '{}');
      CREATE TABLE IF NOT EXISTS confirmations (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), cart_version INTEGER NOT NULL, profile_version INTEGER NOT NULL, expires INTEGER NOT NULL, used INTEGER NOT NULL DEFAULT 0, snapshot TEXT NOT NULL, extra_token TEXT);
      CREATE TABLE IF NOT EXISTS orders (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), created_at INTEGER NOT NULL, snapshot TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS orders_user ON orders(user_id, created_at);
      CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires);
      CREATE TABLE IF NOT EXISTS chat_state (user_id TEXT PRIMARY KEY REFERENCES users(id), state TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS catalog (id INTEGER PRIMARY KEY CHECK(id = 1), data TEXT NOT NULL);
    `);
    const saved = this.one<{ data: string }>('SELECT data FROM catalog WHERE id=1');
    const catalogPath = process.env.CATALOG_PATH || (existsSync('./data/catalog.json') ? './data/catalog.json' : undefined);
    const source = catalog ?? (process.env.CATALOG_SOURCE === 'demo' ? demoCatalog() : catalogPath ? JSON.parse(readFileSync(catalogPath, 'utf8')) : saved ? JSON.parse(saved.data) : demoCatalog());
    this.catalog = z.object({ source: z.string(), restaurants: z.array(restaurantSchema), dishes: z.array(dishSchema) }).parse(source);
    const ids = new Set(this.catalog.restaurants.map(r => r.id));
    if (ids.size !== this.catalog.restaurants.length || new Set(this.catalog.dishes.map(d => d.id)).size !== this.catalog.dishes.length) throw new Error('Duplicate catalog IDs');
    if (this.catalog.dishes.some(d => !ids.has(d.restaurantId))) throw new Error('Dish references missing restaurant');
    this.run('INSERT INTO catalog(id,data) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data', JSON.stringify(this.catalog));
  }
  one<T>(sql: string, ...params: (string | number | null)[]): T | undefined { return this.db.prepare(sql).get(...params) as T | undefined; }
  all<T>(sql: string, ...params: (string | number | null)[]): T[] { return this.db.prepare(sql).all(...params) as T[]; }
  run(sql: string, ...params: (string | number | null)[]) { return this.db.prepare(sql).run(...params); }
  transaction<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try { const result = fn(); this.db.exec('COMMIT'); return result; }
    catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
  close() { this.db.close(); }
}
