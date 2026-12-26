import { randomBytes, randomUUID, scrypt, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { z } from 'zod';
import { centers } from '@twiggy/config';
import { profileSchema } from '@twiggy/validation';
import { type Profile } from '@twiggy/types';
import { Store } from '@twiggy/database/store';
import { requireThat } from './errors.js';
const derive = promisify(scrypt);
export const credentialsSchema = z.object({ email: z.string().email().max(254).transform(s => s.toLowerCase()), password: z.string().min(10).max(128) });
export const signupSchema = credentialsSchema.extend({ name: z.string().trim().min(1).max(80) });
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
export class Auth {
  constructor(private store: Store) {}
  async signup(raw: unknown) {
    const { email, password, name } = signupSchema.parse(raw);
    requireThat(!this.store.one('SELECT id FROM users WHERE email=?', email), 'EMAIL_EXISTS', 'An account with that email already exists.', 409);
    const salt = randomBytes(16).toString('hex');
    const digest = (await derive(password, salt, 64)) as Buffer;
    const id = randomUUID();
    const profile: Profile = { name, address: 'Indiranagar, Bengaluru', city: 'Bengaluru', location: centers.Bengaluru, diet: 'veg', allergens: [], defaultBudget: 500 };
    this.store.transaction(() => {
      this.store.run('INSERT INTO users(id,email,password,profile) VALUES(?,?,?,?)', id, email, `${salt}:${digest.toString('hex')}`, JSON.stringify(profile));
      this.store.run('INSERT INTO carts(user_id) VALUES(?)', id);
    });
    return { userId: id, profile, token: this.issue(id, 'session') };
  }
  async login(raw: unknown) {
    const { email, password } = credentialsSchema.parse(raw);
    const row = this.store.one<{ id: string; password: string; profile: string }>('SELECT id,password,profile FROM users WHERE email=?', email);
    // Use the same password derivation work even for an unknown account.
    const [salt, digest] = row?.password.split(':') ?? ['00000000000000000000000000000000', '00'.repeat(64)];
    const actual = (await derive(password, salt, 64)) as Buffer;
    requireThat(timingSafeEqual(actual, Buffer.from(digest, 'hex')) && row, 'INVALID_CREDENTIALS', 'Email or password is incorrect.', 401);
    return { userId: row.id, profile: profileSchema.parse(JSON.parse(row.profile)), token: this.issue(row.id, 'session') };
  }
  issue(userId: string, kind: 'session' | 'mcp') {
    const token = randomBytes(32).toString('base64url');
    const ttl = kind === 'mcp' ? 7 * 86400000 : 86400000;
    this.store.run('DELETE FROM sessions WHERE expires<?', Date.now());
    this.store.run('INSERT INTO sessions VALUES(?,?,?,?)', hash(token), userId, Date.now() + ttl, kind);
    return token;
  }
  resolve(token?: string) {
    if (!token) return undefined;
    return this.store.one<{ user_id: string; kind: string }>('SELECT user_id,kind FROM sessions WHERE token_hash=? AND expires>?', hash(token), Date.now());
  }
  revoke(token: string) { this.store.run('DELETE FROM sessions WHERE token_hash=?', hash(token)); }
  revokeMcp(userId: string) { this.store.run("DELETE FROM sessions WHERE user_id=? AND kind='mcp'", userId); }
}
