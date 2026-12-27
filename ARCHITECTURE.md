# Twiggy system design

## Components and request flow

The npm workspaces repository contains the React application in `apps/web`, an Express application in `apps/api`, and shared configuration, validation, types, fixtures, and database packages in `packages`.

The browser calls the Express HTTP API for authentication, preferences, menus, cart state, and orders. Genie receives chat requests through `/api/chat`, connects to the authenticated `/mcp` endpoint using the official MCP SDK, and calls the same tools available to external assistants. The MCP server exposes 17 tools with Zod input and output schemas over stateless Streamable HTTP. Commerce methods implement the shared business rules for both entry points.

## Persistence and identity

SQLite stores users, hashed passwords, token hashes, carts, confirmations, immutable order snapshots, chat history, and the validated catalog. The default database is `data/twiggy.sqlite`, configurable with `DATABASE_PATH`. The supplied catalog contains 120 restaurants and 3,000 dishes and loads from `data/catalog.json`.

Browser authentication uses HttpOnly cookies with a 24-hour session lifetime and Secure cookies in production. External clients use bearer tokens created in Preferences with a seven-day lifetime. Token lookup resolves the user before commerce methods execute. Database operations use parameterized statements, and cart and checkout mutations use transactions.

SQLite supports a single application instance with a persistent volume and keeps local setup small. Multiple function instances require a shared durable database and coordination for the per-user chat lock and rate limits. Vercel Functions require a persistence migration because local SQLite files cannot retain application data across instances.

## Ordering rules and confirmation

Commerce checks diet, profile allergens, requested exclusions, restaurant city and open status, availability, quantity limits, and the complete price including delivery and tax. A cart contains dishes from one restaurant. ETA adds preparation time and distance-based travel at 20 km/h with a five-minute travel minimum. The importer normalizes source field names and conservatively infers explicit ingredient allergens from dish names.

`preview_order` creates a five-minute confirmation tied to the user, cart version, profile version, and cart snapshot. Placement validates those bindings and consumes the confirmation once. Changed prices, cart contents, or delivery details invalidate the preview. Orders above INR 2,000 also require a separate high-value acknowledgement token. External clients supply `userConfirmed` after obtaining consent from their user. Genie manages its own separate approval turns in application code.

Restaurant descriptions are cleared from public commerce responses, including MCP tool results, to keep the supplied injected instructions outside the assistant context. Profile safety restrictions remain enforced during direct tool mutations as well as search.

## Genie and streaming

Demo mode uses a deterministic parser. LLM mode uses a Chat Completions tool-calling provider configured through server environment variables. It discovers tool schemas from MCP and limits each request to eight model rounds and 16 model-selected calls. Each provider call has a 45-second timeout. The model's tool allowlist excludes placement, high-value acknowledgement, preview, and profile or constraint edits. The application handles checkout and explicit constraint parsing.

The browser receives chat events, tool progress, previews, and completion metrics over SSE. Assistant text is emitted after provider turns. Order tracking uses `/api/events` and time-derived simulated order states progressing from PLACED through DELIVERED. This avoids a separate worker for the simulator.

## Verification and deployment status

`npm test` checks authentication, isolation, safety, confirmation, MCP calls, provider gating, and catalog import. It includes an official SDK client ordering from the supplied catalog through a real local HTTP socket. `npm run eval` runs 36 synthetic demo cases. `npm run eval:challenge` runs the supplied 40 intents with separate approval turns and isolated in-memory accounts. Its default budget assumption is INR 2,000 when the source omits a budget. Results and metrics are recorded in README and `reports/`.

`npm run test:browser` checks desktop ordering and mobile layout. `npm run llm:smoke` uses the configured real provider and an isolated account and can incur provider charges. A previous OpenRouter smoke request reached a preview successfully.

The production build serves the frontend and API from one Node process. The Docker configuration mounts persistent SQLite storage. Public deployment verification is pending. The user plans to deploy on Vercel, which requires a database and runtime adaptation or a separately hosted persistent API. The public HTTPS app, health endpoint, and authenticated MCP connection must be verified after deployment.
