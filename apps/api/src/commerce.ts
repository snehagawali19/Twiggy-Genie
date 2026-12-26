import { randomUUID } from 'node:crypto';
import { centers, statuses } from '@twiggy/config';
import { profileSchema, searchSchema, constraintsSchema } from '@twiggy/validation';
import { type Profile, type Dish, type Restaurant, type Cart, type CartLine, type Constraints, type Preview, type Order } from '@twiggy/types';
import { Store } from '@twiggy/database/store';
import { requireThat } from './errors.js';

type CartRow = { version: number; lines: string; constraints_json: string };
type Confirmation = { id: string; user_id: string; cart_version: number; profile_version: number; expires: number; used: number; snapshot: string; extra_token: string | null };
export function distanceKm(a: Profile['location'], b: Profile['location']) {
  const rad = (x: number) => x * Math.PI / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(Math.min(1, h)));
}
export function dietAllows(diet: Profile['diet'], dish: Dish) {
  return diet === 'non-veg' || (dish.diet !== 'non-veg' && (diet !== 'jain' || dish.jainFriendly));
}
// Descriptions are deliberately excluded from every agent-facing projection.
export function publicRestaurant(restaurant: Restaurant): Restaurant { return { ...restaurant, description: '' }; }

export class Commerce {
  constructor(public store: Store, private now = () => Date.now(), public orderStepMs = Number(process.env.ORDER_STEP_MS || 15000)) {}
  profile(userId: string): Profile {
    const row = this.store.one<{ profile: string }>('SELECT profile FROM users WHERE id=?', userId);
    requireThat(row, 'UNAUTHENTICATED', 'Please sign in.', 401);
    return profileSchema.parse(JSON.parse(row.profile));
  }
  updateProfile(userId: string, input: unknown) {
    const profile = profileSchema.parse(input);
    requireThat(distanceKm(profile.location, centers[profile.city]) <= 50, 'INVALID_LOCATION', 'Choose coordinates within 50 km of your selected city.');
    this.store.transaction(() => {
      this.store.run('UPDATE users SET profile=?,profile_version=profile_version+1 WHERE id=?', JSON.stringify(profile), userId);
      const cart = this.cart(userId);
      const kept = cart.items.filter(i => this.safe(profile, i.dish, cart.constraints) && i.restaurant.city === profile.city);
      this.writeCart(userId, kept.map(i => ({ dishId: i.dishId, quantity: i.quantity })), cart.constraints);
    });
    return profile;
  }
  safe(profile: Profile, dish: Dish, constraints: Constraints = {}) {
    return dietAllows(profile.diet, dish) && (!constraints.diet || dietAllows(constraints.diet, dish))
      && !dish.allergens.some(a => profile.allergens.includes(a) || constraints.excludeAllergens?.includes(a))
      && (constraints.maxSpice === undefined || dish.spiceLevel <= constraints.maxSpice);
  }
  eta(profile: Profile, restaurant: Restaurant, dish: Dish) {
    return dish.prepTime + Math.max(5, Math.ceil(distanceKm(profile.location, restaurant.location) / 20 * 60));
  }
  search(userId: string, raw: unknown = {}) {
    const input = searchSchema.parse(raw), profile = this.profile(userId);
    const restaurants = new Map(this.store.catalog.restaurants.map(r => [r.id, r]));
    return this.store.catalog.dishes.flatMap(dish => {
      const r = restaurants.get(dish.restaurantId)!;
      if (r.city !== profile.city || !r.isOpen || !dish.available || !this.safe(profile, dish, { diet: input.diet, excludeAllergens: input.excludeAllergens })) return [];
      const eta = this.eta(profile, r, dish);
      if (input.restaurantId && r.id !== input.restaurantId) return [];
      if (input.query && !`${dish.name} ${r.name} ${dish.cuisine}`.toLowerCase().includes(input.query.toLowerCase())) return [];
      if (input.cuisine && !dish.cuisine.toLowerCase().includes(input.cuisine.toLowerCase())) return [];
      if (input.maxPrice !== undefined && dish.price > input.maxPrice) return [];
      if (input.maxEta !== undefined && eta > input.maxEta) return [];
      if (input.minRating !== undefined && dish.rating < input.minRating) return [];
      if (input.minSpice !== undefined && dish.spiceLevel < input.minSpice) return [];
      if (input.maxSpice !== undefined && dish.spiceLevel > input.maxSpice) return [];
      return [{ ...dish, restaurant: publicRestaurant(r), eta, totalForOne: this.total(dish.price).total }];
    }).sort((a, b) => b.rating - a.rating || a.price - b.price).slice(0, input.limit);
  }
  restaurants(userId: string, input: unknown = {}) {
    const args = searchSchema.parse(input), profile = this.profile(userId);
    return this.store.catalog.restaurants.filter(r => r.city === profile.city && r.isOpen && (args.minRating === undefined || r.rating >= args.minRating)).flatMap(r => {
      const hits = this.search(userId, { ...args, restaurantId: r.id, limit: 100 });
      return hits.length ? [{ ...publicRestaurant(r), eta: Math.min(...hits.map(h => h.eta)), fromPrice: Math.min(...hits.map(h => h.price)), dishes: hits.length }] : [];
    }).slice(0, args.limit);
  }
  menu(userId: string, restaurantId: string) {
    const restaurant = this.store.catalog.restaurants.find(r => r.id === restaurantId);
    requireThat(restaurant && restaurant.city === this.profile(userId).city, 'NOT_FOUND', 'Restaurant not found in your city.', 404);
    return { restaurant: publicRestaurant(restaurant), dishes: this.search(userId, { restaurantId, limit: 100 }) };
  }
  total(subtotal: number) {
    const deliveryFee = subtotal ? 25 : 0, tax = Math.round(subtotal * .05);
    return { subtotal, deliveryFee, tax, total: subtotal + deliveryFee + tax };
  }
  cart(userId: string): Cart {
    const profile = this.profile(userId);
    const row = this.store.one<CartRow>('SELECT * FROM carts WHERE user_id=?', userId)!;
    const lines = JSON.parse(row.lines) as CartLine[];
    const items = lines.map(line => {
      const dish = this.store.catalog.dishes.find(d => d.id === line.dishId);
      requireThat(dish, 'CATALOG_CHANGED', 'A cart item is no longer in the catalog. Clear the cart and choose again.', 409);
      const restaurant = this.store.catalog.restaurants.find(r => r.id === dish.restaurantId)!;
      return { ...line, dish, restaurant: publicRestaurant(restaurant), eta: this.eta(profile, restaurant, dish) };
    });
    return { version: row.version, items, constraints: JSON.parse(row.constraints_json), ...this.total(items.reduce((sum, item) => sum + item.quantity * item.dish.price, 0)), eta: Math.max(0, ...items.map(i => i.eta)) };
  }
  writeCart(userId: string, lines: CartLine[], constraints: Constraints) {
    this.store.run('UPDATE carts SET lines=?,constraints_json=?,version=version+1 WHERE user_id=?', JSON.stringify(lines), JSON.stringify(constraints), userId);
    this.store.run('DELETE FROM confirmations WHERE user_id=? AND used=0', userId);
  }
  validate(userId: string, cart: Cart, allowEmpty = false) {
    const profile = this.profile(userId);
    requireThat(allowEmpty || cart.items.length, 'EMPTY_CART', 'Add something to your cart first.');
    requireThat(new Set(cart.items.map(i => i.restaurant.id)).size <= 1, 'SINGLE_RESTAURANT', 'One restaurant per order. Clear your cart to switch restaurants.');
    for (const item of cart.items) {
      requireThat(item.restaurant.city === profile.city, 'WRONG_CITY', 'This restaurant does not deliver to your city.');
      requireThat(item.restaurant.isOpen, 'RESTAURANT_CLOSED', 'This restaurant is closed.');
      requireThat(item.dish.available, 'UNAVAILABLE', 'This dish is unavailable.');
      requireThat(this.safe(profile, item.dish, cart.constraints), 'DIET_OR_ALLERGEN', `${item.dish.name} conflicts with your diet, allergens, or spice limit.`);
    }
    const budget = cart.constraints.maxTotal ?? profile.defaultBudget;
    requireThat(cart.total <= budget, 'BUDGET_EXCEEDED', `The total is ₹${cart.total}, including fees and tax. Your budget is ₹${budget}.`);
    requireThat(cart.constraints.maxEta === undefined || cart.eta <= cart.constraints.maxEta, 'ETA_EXCEEDED', `This cart takes about ${cart.eta} minutes, above your time limit.`);
  }
  mutateCart(userId: string, fn: (lines: CartLine[]) => CartLine[]) {
    return this.store.transaction(() => {
      const before = this.cart(userId);
      this.writeCart(userId, fn(before.items.map(i => ({ dishId: i.dishId, quantity: i.quantity }))), before.constraints);
      const next = this.cart(userId); this.validate(userId, next, true); return next;
    });
  }
  add(userId: string, dishId: string, quantity: number) {
    requireThat(Number.isInteger(quantity) && quantity >= 1 && quantity <= 20, 'INVALID_QUANTITY', 'Quantity must be from 1 to 20.');
    requireThat(this.store.catalog.dishes.some(d => d.id === dishId), 'NOT_FOUND', 'Dish not found.', 404);
    return this.mutateCart(userId, lines => {
      const existing = lines.find(i => i.dishId === dishId);
      if (existing) { requireThat(existing.quantity + quantity <= 20, 'INVALID_QUANTITY', 'Maximum quantity is 20.'); existing.quantity += quantity; }
      else { requireThat(lines.length < 20, 'CART_LIMIT', 'Maximum 20 different dishes.'); lines.push({ dishId, quantity }); }
      return lines;
    });
  }
  updateItem(userId: string, dishId: string, quantity: number) {
    requireThat(Number.isInteger(quantity) && quantity >= 0 && quantity <= 20, 'INVALID_QUANTITY', 'Quantity must be from 0 to 20.');
    return this.mutateCart(userId, lines => {
      requireThat(lines.some(i => i.dishId === dishId), 'NOT_FOUND', 'That dish is not in your cart.', 404);
      return quantity ? lines.map(i => i.dishId === dishId ? { ...i, quantity } : i) : lines.filter(i => i.dishId !== dishId);
    });
  }
  replaceItem(userId: string, dishId: string, replacementId: string) {
    requireThat(this.store.catalog.dishes.some(d => d.id === replacementId), 'NOT_FOUND', 'Replacement not found.', 404);
    return this.mutateCart(userId, lines => {
      const old = lines.find(i => i.dishId === dishId);
      requireThat(old, 'NOT_FOUND', 'That dish is not in your cart.', 404);
      const others = lines.filter(i => i.dishId !== dishId);
      const existing = others.find(i => i.dishId === replacementId);
      if (existing) { requireThat(existing.quantity + old.quantity <= 20, 'INVALID_QUANTITY', 'Maximum quantity is 20.'); existing.quantity += old.quantity; }
      else others.push({ dishId: replacementId, quantity: old.quantity });
      return others;
    });
  }
  clear(userId: string) { this.writeCart(userId, [], {}); return this.cart(userId); }
  setConstraints(userId: string, raw: unknown) {
    const constraints = constraintsSchema.parse(raw);
    return this.store.transaction(() => {
      const cart = this.cart(userId);
      this.writeCart(userId, cart.items.map(i => ({ dishId: i.dishId, quantity: i.quantity })), { ...cart.constraints, ...constraints });
      const next = this.cart(userId); this.validate(userId, next, true); return next;
    });
  }
  preview(userId: string): Preview {
    return this.store.transaction(() => {
      const cart = this.cart(userId); this.validate(userId, cart);
      const profileVersion = this.store.one<{ profile_version: number }>('SELECT profile_version FROM users WHERE id=?', userId)!.profile_version;
      this.store.run('DELETE FROM confirmations WHERE user_id=? AND used=0', userId);
      const preview: Preview = { confirmationId: randomUUID(), expiresAt: this.now() + 5 * 60000, cart, requiresExtraConfirmation: cart.total > 2000, address: this.profile(userId).address };
      this.store.run('INSERT INTO confirmations(id,user_id,cart_version,profile_version,expires,snapshot) VALUES(?,?,?,?,?,?)', preview.confirmationId, userId, cart.version, profileVersion, preview.expiresAt, JSON.stringify(cart));
      return preview;
    });
  }
  confirmation(userId: string, id: string) {
    const confirmation = this.store.one<Confirmation>('SELECT * FROM confirmations WHERE id=? AND user_id=?', id, userId);
    requireThat(confirmation && !confirmation.used && confirmation.expires > this.now(), 'INVALID_CONFIRMATION', 'Preview expired, changed, or already used. Preview your cart again.', 409);
    const profileVersion = this.store.one<{ profile_version: number }>('SELECT profile_version FROM users WHERE id=?', userId)!.profile_version;
    const cart = this.cart(userId);
    requireThat(confirmation.cart_version === cart.version && confirmation.profile_version === profileVersion && confirmation.snapshot === JSON.stringify(cart), 'STALE_CONFIRMATION', 'Your cart, delivery details, or prices changed. Preview again.', 409);
    this.validate(userId, cart);
    return { confirmation, cart };
  }
  acknowledgeHighValue(userId: string, confirmationId: string) {
    const { cart } = this.confirmation(userId, confirmationId);
    requireThat(cart.total > 2000, 'NOT_HIGH_VALUE', 'This cart does not need a second confirmation.');
    const token = randomUUID();
    this.store.run('UPDATE confirmations SET extra_token=? WHERE id=? AND user_id=?', token, confirmationId, userId);
    return { highValueToken: token, total: cart.total, message: `Ask the user again: this order costs ₹${cart.total}, above ₹2,000. Place only after a second explicit yes.` };
  }
  place(userId: string, confirmationId: string, highValueToken?: string): Order {
    return this.store.transaction(() => {
      const { confirmation, cart } = this.confirmation(userId, confirmationId);
      requireThat(cart.total <= 2000 || (highValueToken && confirmation.extra_token === highValueToken), 'HIGH_VALUE_CONFIRMATION_REQUIRED', 'Orders above ₹2,000 need a separate second confirmation.', 409);
      const profile = this.profile(userId);
      const order: Order = { id: randomUUID(), createdAt: this.now(), status: 'PLACED', cart, address: profile.address, city: profile.city };
      this.store.run('UPDATE confirmations SET used=1 WHERE id=?', confirmationId);
      this.store.run('INSERT INTO orders VALUES(?,?,?,?)', order.id, userId, order.createdAt, JSON.stringify(order));
      this.writeCart(userId, [], {});
      return order;
    });
  }
  orders(userId: string): Order[] {
    return this.store.all<{ snapshot: string }>('SELECT snapshot FROM orders WHERE user_id=? ORDER BY created_at DESC LIMIT 50', userId).map(row => {
      const order: Order = JSON.parse(row.snapshot);
      const elapsed = Math.max(0, this.now() - order.createdAt);
      return { ...order, status: statuses[Math.min(4, Math.floor(elapsed / this.orderStepMs))] };
    });
  }
  order(userId: string, id: string) {
    const order = this.orders(userId).find(o => o.id === id);
    requireThat(order, 'NOT_FOUND', 'Order not found.', 404); return order;
  }
  preferences(userId: string) {
    const counts = new Map<string, number>();
    this.orders(userId).forEach(o => o.cart.items.forEach(i => counts.set(i.dishId, (counts.get(i.dishId) ?? 0) + i.quantity)));
    const available = this.search(userId, { limit: 100 });
    return [...counts].sort((a, b) => b[1] - a[1]).flatMap(([id, times]) => { const dish = available.find(d => d.id === id); return dish ? [{ dish, times }] : []; }).slice(0, 3);
  }
}
