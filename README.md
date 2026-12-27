# Twiggy + Genie

## Repository layout

```text
twiggy/
├── apps/
│   ├── api/
│   │   ├── src/          # Express, commerce, auth, MCP and Genie
│   │   └── tests/        # Backend and importer tests
│   └── web/
│       ├── src/          # React components, styles and API client
│       ├── index.html
│       └── vite.config.ts
├── packages/
│   ├── shared/src/       # Synthetic fixtures and common utilities
│   ├── types/src/        # Shared TypeScript contracts
│   ├── database/src/     # SQLite store and catalog importer
│   ├── validation/src/   # Zod schemas
│   └── config/src/       # Cities, allergens and order constants
├── tests/e2e/            # Playwright browser journeys
├── scripts/              # Development, import, evaluation and MCP tools
├── docs/                 # Architecture, API, dataset and original brief
├── data/                 # Dataset examples and local database
├── reports/              # Evaluation results
├── .github/workflows/    # CI
├── Dockerfile
├── compose.yaml
└── package.json
```

## Run locally

Requires **Node.js 24+** and npm. Run the setup commands from the repository root. Copy `.env.example` only when creating your local configuration.

```powershell
npm install
Copy-Item .env.example .env
npm run dev
```

Open **http://localhost:5173**. Create an account with any email and a password of at least 10 characters. Email verification is not part of this local project. Set your delivery address, coordinates, diet, allergens, and usual budget in Preferences.

The API and MCP endpoint run at **http://127.0.0.1:3001**. Development starts both servers. Persistent data lives in `data/twiggy.sqlite`; evaluations and tests use separate in-memory databases.

For a production build served by one Node process:

```powershell
npm run build
npm start
```

Open **http://localhost:3001**. Use HTTPS and `NODE_ENV=production` on a public deployment. The compiled server is in `apps/api/dist/` and the frontend is in root `dist/`.

## Try it

1. In Preferences, choose Vegetarian and exclude peanuts.
2. Tell Genie: **“Order something spicy under ₹300 in 30 minutes, no peanuts.”**
3. Inspect the tool trace and the complete cart preview. Nothing has been ordered yet.
4. Say **“swap it for something less spicy”**, then **“yes”**.
5. Follow the order through Placed → Accepted → Preparing → Out for delivery → Delivered. Each demo stage takes 15 seconds.
.



## Challenge dataset

The supplied JSON files are included under `data/challenge/`. To reimport them after a data change, run:

```powershell
npm run data:import -- .\data\challenge --out data/catalog.json
```

The importer recursively finds `restaurants.json` and `dishes.json`, or their CSV equivalents. A single JSON object containing both arrays also works. It validates the complete catalog before writing `data/catalog.json`; it does not overwrite users, carts, or orders. IDs such as `R001` and `D0001` are preserved.

Set this in `.env` and restart:

```dotenv
CATALOG_PATH=./data/catalog.json
```

The challenge's `veg_type`, `prep_minutes`, and singular allergen labels are normalized during import. The source has fish dishes with no fish allergen tag; the importer conservatively adds allergens strongly implied by dish names. For other schemas, copy `data/field-map.example.json`, map canonical field names to source fields (nested dot paths work), and pass `--map your-map.json`. Required schema and field meanings are in [DATASET.md](docs/DATASET.md). Unknown allergens, missing allergy/Jain/open status metadata, duplicate IDs, contradictory diets, and broken restaurant references fail validation.

Catalog changes retain immutable order snapshots and invalidate changed checkout previews. Remove unavailable old cart entries by clearing your cart if importing a catalog with different IDs. The imported catalog is persisted in SQLite; removing `CATALOG_PATH` later does not automatically restore demo data. Use a new `DATABASE_PATH` for a fresh demo.

## Use a real LLM
Set these values in your local `.env` (never commit API keys):

```dotenv
AGENT_MODE=llm
LLM_BASE_URL=https://openrouter.ai/api/v1
LLM_API_KEY=your-provider-key
LLM_MODEL=openai/gpt-4o-mini
```

Set `LLM_INPUT_USD_PER_MILLION` and `LLM_OUTPUT_USD_PER_MILLION` to your provider's prices for estimated cost reporting. The default example configuration runs in demo mode.

The adapter uses the Chat Completions tool-calling interface and discovers tool schemas from the actual MCP server. Other providers exposing that interface can use their own base URL. Each chat request allows eight model rounds and 16 model-selected tool calls, with a 45-second timeout per provider call. Run `npm run llm:smoke` to check the configured provider against an isolated in-memory account and the challenge catalog. It prints tool and outcome metadata and incurs provider charges.

Checkout, high-value approvals, and explicit budget parsing run in application code. Demo mode uses a deterministic parser. A previous live OpenRouter smoke test with `openai/gpt-4o-mini` searched dishes, added an item, and reached a cart preview.

## Connect a real MCP client

In the app, open **Preferences → Connect an MCP assistant → Create token**. Copy the token once. It expires after 7 days and can be revoked from the same panel. Browser sessions expire after 24 hours. Only token hashes are stored in the database.

Use the [official MCP Inspector](https://github.com/modelcontextprotocol/inspector):

```powershell
npx @modelcontextprotocol/inspector
```

Select **Streamable HTTP**, URL `http://127.0.0.1:3001/mcp`, and set an `Authorization` header to `Bearer YOUR_TOKEN`. Connect and list tools. Every tool publishes typed input and output schemas. The server uses the [official TypeScript MCP SDK](https://github.com/modelcontextprotocol/typescript-sdk).

The authentication mechanism is a personal bearer token, not an OAuth authorization server. Use clients that support custom bearer headers, including Inspector. A public HTTPS URL can serve the same endpoint; the project does not claim compatibility with clients that require OAuth discovery.

For Cursor, use its HTTP MCP configuration with the same URL and authorization header, keeping the token out of source control. A read-only smoke test is also provided:

```powershell
$env:TWIGGY_MCP_TOKEN = 'paste-your-token-locally'
npm run mcp:smoke
```

Available tools: `get_profile`, `update_profile`, `search_restaurants`, `search_dishes`, `get_menu`, `get_cart`, `set_cart_constraints`, `add_to_cart`, `update_cart_item`, `replace_cart_item`, `clear_cart`, `preview_order`, `acknowledge_high_value`, `place_order`, `list_orders`, `get_order`, `get_preferences`.

The integration tests use the official SDK client over a real HTTP socket, including discovery, schema checking, allergy rejection, preview, and placement. Inspector can be used for the manual walkthrough; a manual Inspector session is not claimed as completed.

## Verification and evaluations

```powershell
npm run build
npm test
npm run eval
npm run eval:challenge
npm run test:browser
```

Browser tests use installed Microsoft Edge on Windows. On other systems, run `npx playwright install chromium` and set `PLAYWRIGHT_BROWSER=chromium`. Browser screenshots and traces go to `test-results/`. CI installs Chromium and runs the full set of checks.

The synthetic evaluation runner creates isolated accounts, calls the HTTP signup/profile/chat endpoints, drives Genie through real MCP roundtrips, and checks cart/order outcomes after every turn. It reports task success, constraint violations, tool calls, scenario latency, and cost in `reports/eval-results.json`, `reports/eval-results.md`, and the block below. Running an evaluation does not change your development database. `npm run eval:challenge` separately runs the exact supplied 40 requests and expectation fields with the real catalog; its per-case report is in `reports/challenge-eval.json`.

<!-- EVAL_RESULTS_START -->
Evaluated 2026-12-27T07:55:37.334Z. Suite: **Synthetic demo intents — NOT the assignment’s supplied 40 intents**. Agent: **demo**.

| Metric | Measured result |
| --- | --- |
| Task success | 36/36 (100%) |
| Constraint violations | 0 |
| Average tool calls per scenario | 5.69 |
| Average scenario latency | 57 ms |
| Total model cost | $0.000000 |

Latency includes all chat turns, MCP roundtrips, and outcome reads, excluding account setup. Demo mode uses no model, so its $0 cost and speed do not predict LLM performance. These are development fixtures, not an independent model-quality benchmark.

No failing scenarios in this run.

<!-- EVAL_RESULTS_END -->

<!-- CHALLENGE_EVAL_START -->
Original challenge intents: **40/40 passed (100%)** in **demo** mode. Constraint violations: **0**. Average tool calls: **4.53**. Average case latency: **91 ms**. Model cost: **$0.000000**. Each case uses its exact supplied first-turn request and profile; the evaluator sends separate approval turns only after a preview. For source profiles without budget, evaluation sets defaultBudget to INR 2,000. An explicit source budget is preserved. Above-2,000 reapproval applies only if a valid in-budget preview exists. See `reports/challenge-eval.json` for every outcome and failure.

No failures.

<!-- CHALLENGE_EVAL_END -->

For custom intent sets, normalize at least 25 of them to [data/intent-format.example.json](data/intent-format.example.json), keeping their IDs, wording, and expected outcomes. Then run:

```powershell
npm run eval -- --intents data/imported/intents.json
```

This requires `CATALOG_PATH` and validates the case schema; unsupported case formats fail clearly. The synthetic demo pass rate must not be presented as the challenge result or as live-LLM performance. The challenge report uses the supplied intents directly.


## Deployment

Public deployment is pending. The planned platform is Vercel. Its Functions require shared durable storage because local SQLite files cannot persist application data. The current backend requires a database/runtime adaptation for Vercel Functions, or a persistent API host behind the Vercel frontend. See [Vercel runtime storage documentation](https://vercel.com/docs/functions/runtimes).

For a persistent Node host, use Node 24+, `npm ci`, `npm run build`, and `npm start`. Set `HOST=0.0.0.0`, the host-assigned `PORT`, `APP_ORIGIN` to the public HTTPS origin, `NODE_ENV=production`, and `DATABASE_PATH` to persistent writable storage. Set the LLM variables on the server for Genie LLM mode. Preserve the public Host header and disable proxy buffering for SSE. Verify `/api/health`, account login, and `/mcp` using an external client after deployment.

```powershell
docker compose up --build
```

This runs the local HTTP demo on port 3001 with a named SQLite volume. Docker configuration is provided but has not been executed in this workspace. Preserve the request Host header and disable proxy buffering for `/api/chat` and `/api/events`. No deployment has been published automatically.

Run **one application instance** with its SQLite volume. The endpoint rate limits are in-process and conservative when multiple users share a proxy IP. There is no email verification/reset flow, OAuth issuer, payments, real courier integration, geocoder, shared ordering, voice, or weather service. Public operations also need backups and monitoring appropriate to the deployment.

## Project map

- `apps/api/src/commerce.ts`: shared commerce rules, confirmations, pricing, ETA, and lifecycle.
- `apps/api/src/tools.ts`: 17 typed MCP tool definitions, all scoped to the authenticated user.
- `apps/api/src/agent.ts`: guarded chat state machine, demo interpreter, real LLM adapter.
- `apps/api/src/app.ts`: HTTP API, authentication middleware, SSE, and stateless Streamable HTTP.
- `packages/database/src/store.ts`: parameterized SQLite persistence and transactions.
- `packages/database/src/importer.ts`: validated JSON/CSV ingestion and field mapping.
- `packages/validation/src/index.ts`: reusable Zod schemas.
- `packages/types/src/index.ts`: shared TypeScript contracts.
- `packages/config/src/index.ts`: city, allergen, and lifecycle constants.
- `apps/web/src/`: responsive React app and original SVG food illustrations.
- `apps/api/tests/` and `tests/e2e/`: backend, transport, security, importer, and browser checks.
- `scripts/eval.ts`: reproducible end-to-end benchmark runner.
- [ARCHITECTURE.md](ARCHITECTURE.md): design decisions and trust boundaries.
- [API.md](docs/API.md): API endpoints and confirmation examples.

Illustrations are original SVGs; no external image/font service is required.
