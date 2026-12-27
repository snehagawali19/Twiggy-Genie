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

Run the documented commands from the repository root. Each app and package has its own npm workspace manifest. The root owns the lockfile and orchestration scripts. API and web import common code through workspace package names. Generated frontend output is in root `dist/`; compiled API and package output is in each workspace's `dist/`. MCP remains in `apps/api` because it uses the same HTTP server and per-user authentication. The time-based simulator needs no background worker.

A working food-commerce backend, authenticated remote MCP server, and React food-ordering companion. Genie calls the same MCP endpoint that external assistants use. All orders are simulated; there are no payments or real deliveries.

Built from `docs/requirements.md` and the supplied challenge dataset. The default catalog now contains **120 restaurants and 3,000 dishes across six cities**. Source JSON and the original 40 intents are in `data/challenge/`; the validated catalog is `data/catalog.json`. Synthetic fixtures are still used only by unit tests, browser tests, and the separate demo evaluation suite. The natural-language demo agent runs without credentials. A real tool-calling LLM adapter is included and requires provider configuration.

## Run locally

Requires **Node.js 24+** and npm. Dependencies are already installed in this workspace.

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

Other examples: “Order paneer under ₹600”, “make it two”, “Recommend South Indian”, “the second one”, “my usual”, “track my order”, “clear cart”. For the high-value flow, set a larger budget and request “Order truffle under ₹4000”. Genie asks for **two separate yes responses**.

Budget is the complete total: dish subtotal + ₹25 delivery + 5% simulated tax, rounded to the nearest rupee. Two ₹229 dishes cost ₹506. Carts contain dishes from one restaurant. Diet and allergy checks always apply, including to direct API/MCP requests. ETA is the slowest dish's prep time plus Haversine-distance travel at 20 km/h, with a 5-minute travel minimum. These are explicit simulation rules, not real logistics or tax calculations.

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
LLM_MODEL=your-tool-capable-model-id
LLM_INPUT_USD_PER_MILLION=
LLM_OUTPUT_USD_PER_MILLION=
```

The adapter uses the Chat Completions tool-calling interface and discovers tool schemas from the actual MCP server. Other providers exposing that interface can use their own base URL. Set prices from your provider if you want measured token cost estimates; otherwise cost is reported as unknown. Requests are bounded to 8 model rounds, 16 model-selected tool calls, and a 45-second timeout per model call. Run `npm run llm:smoke` to check the configured provider against an isolated in-memory account and the challenge catalog; it prints tool and outcome metadata without printing the key.

Checkout, high-value approvals, and explicit budget parsing remain in application code. The model cannot invoke `place_order`, the high-value approval tool, or profile/constraint edits. The demo agent is an intentionally limited deterministic parser, not an LLM or a claim of general natural-language competence. The real-provider path has a mock provider test and was smoke tested with the locally configured OpenRouter key and `openai/gpt-4o-mini`: the model searched dishes, added a vegetarian item, and showed a preview without placing an order. That single request took about 6.3 seconds and reported about $0.0011 in estimated model cost. Replies arrive in SSE chunks after provider turns, and tool progress is live; provider token-by-token streaming is not implemented.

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
Evaluated 2026-12-26T11:57:31.512Z. Suite: **Synthetic demo intents — NOT the assignment’s supplied 40 intents**. Agent: **demo**.

| Metric | Measured result |
| --- | --- |
| Task success | 36/36 (100%) |
| Constraint violations | 0 |
| Average tool calls per scenario | 5.69 |
| Average scenario latency | 103 ms |
| Total model cost | $0.000000 |

Latency includes all chat turns, MCP roundtrips, and outcome reads, excluding account setup. Demo mode uses no model, so its $0 cost and speed do not predict LLM performance. These are development fixtures, not an independent model-quality benchmark.

No failing scenarios in this run.

<!-- EVAL_RESULTS_END -->

<!-- CHALLENGE_EVAL_START -->
Original challenge intents: **40/40 passed (100%)** in **demo** mode. Constraint violations: **0**. Average tool calls: **4.53**. Average case latency: **47 ms**. Model cost: **$0.000000**. Each case uses its exact supplied first-turn request and profile; the evaluator sends separate approval turns only after a preview. For source profiles without budget, evaluation sets defaultBudget to INR 2,000. An explicit source budget is preserved. Above-2,000 reapproval applies only if a valid in-budget preview exists. See `reports/challenge-eval.json` for every outcome and failure.

No failures.

<!-- CHALLENGE_EVAL_END -->

For custom intent sets, normalize at least 25 of them to [data/intent-format.example.json](data/intent-format.example.json), keeping their IDs, wording, and expected outcomes. Then run:

```powershell
npm run eval -- --intents data/imported/intents.json
```

This requires `CATALOG_PATH` and validates the case schema; unsupported case formats fail clearly. The synthetic demo pass rate must not be presented as the challenge result or as live-LLM performance. The challenge report uses the supplied intents directly.

An early verification failure exposed an incorrect test assumption: “make it two” on two ₹229 dishes was expected to fit the ₹500 default budget. The actual total is ₹506. The server correctly blocked it. The successful quantity-edit scenario now explicitly uses a larger budget, and a separate budget-trap evaluation verifies the rejection. This is a test correction, not a claimed model failure. Demo mode cannot reliably resolve arbitrary restaurant names, complex group requests, or all Hinglish variations; use the real LLM configuration and the supplied-intent suite to measure those cases.

## Deployment

```powershell
docker compose up --build
```

This runs the local HTTP demo on port 3001 with a named SQLite volume. Docker configuration is provided but has not been executed in this workspace. For public hosting, build the Dockerfile on a host with a persistent disk, set `APP_ORIGIN` to the public HTTPS origin, set `NODE_ENV=production`, and terminate TLS with your host or reverse proxy. Preserve the request Host header and disable proxy buffering for `/api/chat` and `/api/events`. No deployment has been published automatically.

Run **one application instance** with its SQLite volume. SQLite is suitable for this project; horizontally scaled production requires a shared database plus distributed rate limits and chat locks. The endpoint rate limits are in-process and conservative when multiple users share a proxy IP. There is no email verification/reset flow, OAuth issuer, payments, real courier integration, geocoder, shared ordering, voice, or weather service. Public operations also need backups and monitoring appropriate to the deployment.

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
- [ARCHITECTURE.md](docs/ARCHITECTURE.md): design decisions and trust boundaries.
- [API.md](docs/API.md): API endpoints and confirmation examples.

Illustrations are original SVGs; no external image/font service is required.
