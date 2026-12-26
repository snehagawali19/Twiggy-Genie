import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { readCatalogSource } from '../apps/api/src/importer.js';
const args = process.argv.slice(2), source = args[0];
if (!source) { console.error('Usage: npm run data:import -- <extracted-folder-or-catalog.json> [--map field-map.json] [--out data/imported/catalog.json]'); process.exit(1); }
const mapPath = args.includes('--map') ? args[args.indexOf('--map') + 1] : undefined;
const out = resolve(args.includes('--out') ? args[args.indexOf('--out') + 1] : 'data/imported/catalog.json');
try {
  const catalog = readCatalogSource(resolve(source), mapPath ? JSON.parse(readFileSync(mapPath, 'utf8')) : {});
  mkdirSync(dirname(out), { recursive: true }); writeFileSync(out, JSON.stringify(catalog, null, 2));
  console.log(`Validated ${catalog.restaurants.length} restaurants and ${catalog.dishes.length} dishes.\nSaved: ${out}\nSet CATALOG_PATH=${out} in .env and restart Twiggy. Existing orders keep their snapshots.`);
} catch (error) { console.error((error as Error).message); process.exit(1); }
