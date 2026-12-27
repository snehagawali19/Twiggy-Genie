import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { cities } from '@twiggy/config';
import { restaurantSchema, dishSchema } from '@twiggy/validation';
import { type Catalog } from '@twiggy/types';
type Row = Record<string, unknown>;
type FieldMap = { restaurants?: Record<string, string>; dishes?: Record<string, string> };

export function parseCsv(text: string): Row[] {
  const rows: string[][] = []; let row: string[] = [], field = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') { if (quoted && text[i + 1] === '"') { field += '"'; i++; } else quoted = !quoted; }
    else if (c === ',' && !quoted) { row.push(field); field = ''; }
    else if ((c === '\n' || c === '\r') && !quoted) { if (c === '\r' && text[i + 1] === '\n') i++; row.push(field); if (row.some(Boolean)) rows.push(row); row = []; field = ''; }
    else field += c;
  }
  if (quoted) throw new Error('Unclosed CSV quoted field');
  if (field || row.length) { row.push(field); rows.push(row); }
  const headers = rows.shift()?.map(h => h.trim().replace(/^\uFEFF/, '')) ?? [];
  if (new Set(headers).size !== headers.length) throw new Error('Duplicate CSV columns');
  return rows.map((r, i) => { if (r.length !== headers.length) throw new Error(`CSV row ${i + 2} has ${r.length} columns; expected ${headers.length}`); return Object.fromEntries(headers.map((h, n) => [h, r[n]])); });
}
function get(row: Row, ...paths: string[]) {
  for (const path of paths) {
    const value = path.split('.').reduce<unknown>((value, key) => value && typeof value === 'object' ? (value as Row)[key] : undefined, row);
    if (value !== undefined && value !== null && value !== '') return value;
  }
  return undefined;
}
function bool(value: unknown, field: string): boolean {
  if (value === true || value === 1 || value === '1' || /^(true|yes|open)$/i.test(String(value))) return true;
  if (value === false || value === 0 || value === '0' || /^(false|no|closed)$/i.test(String(value))) return false;
  throw new Error(`Missing or unrecognized ${field}: ${String(value)}. Provide an explicit field mapping; safety values are never guessed.`);
}
function list(value: unknown) {
  if (Array.isArray(value)) return value.map(String);
  if (value === undefined) throw new Error('Missing allergens. Use [] for an explicitly empty list.');
  const text = String(value).trim();
  if (text.startsWith('[')) { const parsed = JSON.parse(text); if (!Array.isArray(parsed)) throw new Error('Allergens must be an array'); return parsed.map(String); }
  if (!text || /^(none|no allergens|n\/a)$/i.test(text)) return [];
  return text.split(/[;,|]/).map(v => v.trim());
}
const allergyAliases: Record<string, string> = { peanut: 'peanuts', nut: 'tree_nuts', nuts: 'tree_nuts', tree_nut: 'tree_nuts', 'tree nuts': 'tree_nuts', 'tree-nuts': 'tree_nuts', almond: 'tree_nuts', almonds: 'tree_nuts', cashew: 'tree_nuts', cashews: 'tree_nuts', milk: 'dairy', lactose: 'dairy', wheat: 'gluten', egg: 'eggs', prawn: 'shellfish', prawns: 'shellfish', shrimp: 'shellfish', soybean: 'soy', soya: 'soy' };
export function normalizeCatalog(restaurants: Row[], dishes: Row[], mapping: FieldMap = {}): Catalog {
  const restaurantRows = restaurants.map((r, index) => {
    const pick = (key: string, ...aliases: string[]) => get(r, mapping.restaurants?.[key] ?? key, ...aliases);
    const rawCity = String(pick('city')).toLowerCase();
    const city = rawCity === 'bangalore' ? 'Bengaluru' : rawCity === 'new delhi' ? 'Delhi' : cities.find(c => c.toLowerCase() === rawCity);
    try { return restaurantSchema.parse({
      id: String(pick('id', 'restaurant_id', 'restaurantId') ?? ''), name: pick('name', 'restaurant_name'), city,
      cuisine: Array.isArray(pick('cuisine', 'cuisines')) ? (pick('cuisine', 'cuisines') as string[]).join(', ') : pick('cuisine', 'cuisines'),
      rating: Number(pick('rating', 'avg_rating')), location: { lat: Number(pick('lat', 'latitude', 'location.lat', 'location.latitude')), lng: Number(pick('lng', 'longitude', 'lon', 'location.lng', 'location.longitude')) },
      isOpen: bool(pick('isOpen', 'is_open', 'open', 'status'), 'restaurant open status'), description: pick('description') ?? '', accent: pick('accent') ?? '#dce6d5',
    }); } catch (e) { throw new Error(`Restaurant row ${index + 1}: ${(e as Error).message}`); }
  });
  const dishRows = dishes.map((r, index) => {
    const pick = (key: string, ...aliases: string[]) => get(r, mapping.dishes?.[key] ?? key, ...aliases);
    try {
      const rawDiet = String(pick('diet', 'diet_type', 'veg_nonveg', 'veg_type') ?? '').toLowerCase().trim();
      const diet = ({ veg: 'veg', vegetarian: 'veg', egg: 'non-veg', 'non-veg': 'non-veg', nonveg: 'non-veg', 'non veg': 'non-veg', 'non-vegetarian': 'non-veg', jain: 'jain' } as Row)[rawDiet]
        ?? (pick('isVeg', 'is_veg', 'vegetarian') !== undefined ? bool(pick('isVeg', 'is_veg', 'vegetarian'), 'vegetarian flag') ? 'veg' : 'non-veg' : undefined);
      const restaurantId = String(pick('restaurantId', 'restaurant_id') ?? '');
      const dishAllergens = list(pick('allergens', 'allergen_list')).map(a => { const key = a.toLowerCase().trim(); return allergyAliases[key] ?? key; });
      const dishName = String(pick('name', 'dish_name') ?? '').toLowerCase();
      // The supplied catalog has Fish Fry entries with an empty allergen list. Add only
      // allergens strongly implied by an ingredient named in the dish title.
      if (/\b(fish|salmon|tuna)\b/.test(dishName)) dishAllergens.push('fish');
      if (/\b(prawn|shrimp|crab|lobster)\b/.test(dishName)) dishAllergens.push('shellfish');
      if (/\b(egg|omelette|omelet)\b/.test(dishName) || rawDiet === 'egg') dishAllergens.push('eggs');
      if (/\b(peanut)\b/.test(dishName)) dishAllergens.push('peanuts');
      if (/\b(almond|cashew|walnut|pistachio)\b/.test(dishName)) dishAllergens.push('tree_nuts');
      if (/\b(paneer|cheese|curd|yogurt|yoghurt|milk|lassi)\b/.test(dishName)) dishAllergens.push('dairy');
      if (/\b(tofu|soy|soya)\b/.test(dishName)) dishAllergens.push('soy');
      // Ambiguous "nuts" conservatively excludes both peanut and tree-nut profiles.
      if (list(pick('allergens', 'allergen_list')).some(a => /^nuts?$/i.test(a))) dishAllergens.push('peanuts');
      return dishSchema.parse({ id: String(pick('id', 'dish_id') ?? ''), restaurantId, name: pick('name', 'dish_name'),
        cuisine: pick('cuisine') ?? restaurantRows.find(r => r.id === restaurantId)?.cuisine, diet,
        jainFriendly: bool(pick('jainFriendly', 'jain_friendly', 'is_jain', 'is_jain_friendly'), 'Jain-friendly flag'),
        spiceLevel: Number(pick('spiceLevel', 'spice_level')), allergens: [...new Set(dishAllergens)],
        price: Number(pick('price', 'price_inr')), prepTime: Number(pick('prepTime', 'prep_time', 'prep_time_minutes', 'prep_time_min', 'prep_minutes')),
        rating: Number(pick('rating', 'avg_rating')), available: pick('available', 'is_available') === undefined ? true : bool(pick('available', 'is_available'), 'dish availability'),
      });
    } catch (e) { throw new Error(`Dish row ${index + 1}: ${(e as Error).message}`); }
  });
  if (!restaurantRows.length || !dishRows.length) throw new Error('Catalog must contain restaurants and dishes');
  const restaurantIds = new Set(restaurantRows.map(r => r.id));
  if (restaurantIds.size !== restaurantRows.length || new Set(dishRows.map(d => d.id)).size !== dishRows.length) throw new Error('Duplicate restaurant or dish IDs');
  if (dishRows.some(d => !restaurantIds.has(d.restaurantId))) throw new Error('Dish references an unknown restaurant');
  if (dishRows.some(d => d.diet === 'non-veg' && d.jainFriendly)) throw new Error('Inconsistent safety data: non-vegetarian dish marked Jain-friendly');
  return { source: 'imported-dataset', restaurants: restaurantRows, dishes: dishRows };
}
export function readCatalogSource(path: string, mapping: FieldMap = {}) {
  if (statSync(path).isFile()) {
    const raw = JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''));
    return normalizeCatalog(raw.restaurants, raw.dishes, mapping);
  }
  const walk = (folder: string): string[] => readdirSync(folder, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(join(folder, e.name)) : [join(folder, e.name)]);
  const files = walk(path);
  const load = (name: string) => {
    const file = files.find(p => p.toLowerCase().endsWith(`${name}.json`)) ?? files.find(p => p.toLowerCase().endsWith(`${name}.csv`));
    if (!file) throw new Error(`Could not find ${name}.json or ${name}.csv in ${path}`);
    const raw = readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
    if (file.endsWith('.csv')) return parseCsv(raw);
    const value = JSON.parse(raw); return Array.isArray(value) ? value : value[name];
  };
  return normalizeCatalog(load('restaurants'), load('dishes'), mapping);
}
