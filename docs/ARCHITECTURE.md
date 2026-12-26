# Architecture and design decisions

```mermaid
flowchart LR
  Browser[React web app] -->|HttpOnly session cookie| HTTP[Express API]
  Browser -->|SSE chat and order updates| HTTP
  HTTP --> Genie[Genie state machine]
  Genie -->|Official SDK client / bearer / HTTP| MCP[Stateless MCP endpoint]
  External[Inspector or MCP assistant] -->|Per-user bearer token| MCP
  MCP --> Tools[Typed tool registry]
  HTTP --> Tools
  Tools --> Commerce[Shared commerce rules]
  Commerce --> DB[(SQLite WAL)]
  Genie -->|Optional tool-calling provider| LLM[OpenAI-compatible LLM API]
  Dataset[Validated JSON or CSV] --> Importer[Catalog importer]
  Importer --> DB
```

## Responsibilities

The Express process hosts commerce, the MCP endpoint, chat SSE, order SSE, and compiled static assets. Vite runs separately only in development. React uses the HTTP API; Genie uses a real MCP SDK client over loopback HTTP. All mutations converge on `Commerce`, including direct REST tool calls. MCP belongs in `apps/api` because it shares the process, authentication, and commerce instance. The order simulator derives status from timestamps and needs no background worker.

Node 24 supplies `node:sqlite`, so no native SQLite dependency or external database is required. SQL statements are parameterized. SQLite runs in WAL mode with foreign keys enabled. The process uses synchronous, short transactions for cart updates and checkout; external network work happens outside transactions. One deployment instance is supported. A shared database, distributed chat locks, and distributed limits are needed before adding replicas.

## Data model

| Table | Ownership and purpose |
| --- | --- |
| `users` | Random ID, unique normalized email, salted scrypt password, validated profile and profile version |
| `sessions` | SHA-256 hash of random bearer/session token, user FK, expiry, token kind |
| `carts` | One row per user, cart version, JSON lines, temporary ordering constraints |
| `confirmations` | Random ID, user FK, cart/profile versions, exact cart snapshot, expiry, consumed flag, extra high-value token |
| `orders` | User FK, timestamp, immutable cart/address snapshot |
| `chat_state` | One state machine per user, pending preview, optional high-value token, last recommendations, last 12 history messages |
| `catalog` | Validated catalog snapshot, including provenance |

Catalog records are kept as validated JSON rather than fully normalized product tables because the assignment's catalog is small and read-mostly. The runtime reads its validated in-memory snapshot. Account, cart, order, confirmation, and chat writes remain transactional SQLite records. Importing another catalog does not rewrite existing order snapshots.

## Identity and transport

Passwords use Node's standard scrypt implementation with a fresh random salt and timing-safe comparisons. Unknown-account login still performs password derivation. Browser sessions use `HttpOnly`, `SameSite=Strict` cookies, with `Secure` in production. MCP accepts bearer tokens; tokens are random, expire, and are stored only as hashes. The user ID comes exclusively from the authenticated session, never from tool arguments. Catalog lookup is scoped to the user's city, and all carts/orders are keyed by that user ID.

The MCP server uses the official SDK's `StreamableHTTPServerTransport` in stateless mode. A new server and transport are created per request with that request's authenticated user captured in its tool callbacks. No shared transport can leak an identity across clients. `GET`/`DELETE` return 405 because standalone SSE sessions are not used. Inputs and structured outputs have Zod schemas. Tool errors return `isError`; unauthenticated transport requests return HTTP 401.

This is personal-token authentication, not an OAuth authorization server. Inspector and clients supporting bearer headers can connect. Public clients requiring OAuth discovery need an OAuth integration before they can connect. Host and Origin checks mitigate DNS rebinding and cross-origin requests. The API sets security headers and limits JSON bodies. Login and general API rate limits are in-process.

## Invariants enforced in code

- A dish must satisfy both the profile diet and any temporary diet constraint. Jain requires vegetarian plus a true Jain-friendly flag.
- Dish allergens must be disjoint from both profile allergens and temporary exclusions. Search cannot weaken profile restrictions.
- Only available dishes from open restaurants in the delivery city can be added. A cart belongs to one restaurant.
- The whole cart must fit the active budget including fees/tax and the ETA limit. Quantities are integral, 1–20 per dish. Removal accepts zero.
- Cart mutations and substitutions run in transactions. A rejected replacement leaves the original cart and preview unchanged.
- Cart edits invalidate all unused confirmations. Profile updates increment a separate version and remove incompatible cart lines.
- Checkout rechecks current profile, catalog, open status, fees, and constraints, even when the cart was previously valid.

The catalog's restaurant descriptions are never projected into agent tool results. This removes the explicit injection-bearing field described in the brief. Other strings remain untrusted data: they are React-escaped, are never executed, and cannot directly invoke a tool. The LLM receives instructions to treat tool content as data; actual ordering is unavailable to it. Safety-critical metadata is validated on import; unknown allergens cause an error instead of becoming an empty list.

The system relies on the catalog's allergy metadata; it cannot know kitchen cross-contamination or undeclared ingredients. The demo is a software simulation.

## Why confirmation IDs live in code

An LLM instruction such as “wait for yes” is insufficient because clients can call commerce tools directly. `preview_order` creates a random five-minute capability bound to user, cart version, profile version, and exact cart contents/prices. `place_order` rejects expired, stale, foreign, unknown, or used capabilities. It consumes the capability, writes the immutable order, and clears the cart in one transaction. A replay or a competing checkout cannot create another order.

```mermaid
stateDiagram-v2
  [*] --> Browsing
  Browsing --> Previewed: preview_order
  Previewed --> Browsing: cart/profile changes, no, or expiry
  Previewed --> Placed: explicit yes and total at most 2000
  Previewed --> SecondQuestion: first yes and total above 2000
  SecondQuestion --> Placed: second explicit yes with extra token
  SecondQuestion --> Browsing: changes, no, or expiry
  Placed --> [*]
```

For Genie, only an exact standalone affirmative message advances confirmation. A request such as “order paneer and yes, place it” cannot act as consent to a preview that has not yet been shown. The high-value flow asks a second question and requires another user turn. The LLM cannot call placement, acknowledgement, preview, profile edits, or constraint edits; those are application-controlled operations. A valid high-value token is separately required in commerce.

External MCP clients must display the preview and accurately represent user confirmation. The server enforces the protocol capabilities and `userConfirmed: true`; it cannot independently see an external client's UI or prove that a human actually clicked yes. It does not claim to solve consent authenticity for a malicious external client holding the user's bearer token.

## Ask versus act

The local demo interpreter asks one focused cuisine question for a vague “I'm hungry”. Concrete requests search within the profile and turn-specific constraints, select a suitable dish, and show a preview. Recommendation requests list options without adding them. Follow-up ordinals choose from the last result set; quantity edits update the existing line; milder swaps use an atomic replacement. All proposed choices still pass the commerce validators.

The optional real provider uses schemas discovered from MCP and a bounded tool-call loop. The conversation keeps the last 12 messages server-side. Budget, allergy, and dietary constraints explicitly recognized in the user's turn are applied by code. The parser is intentionally limited; a provider may ask for clarification for unsupported expressions. A failed provider request returns a useful chat error and does not silently switch providers or pretend a model was called.

Model usage is read from provider responses. Cost is computed only when both pricing values and usage are available; otherwise it is unknown. Demo cost is zero because no model is invoked. LLM transport is not yet provider-token streaming; tool events are streamed immediately, and text is streamed per completed response chunk.

## Order simulator and updates

Status is derived from the persisted order timestamp and a configurable stage interval. This makes the five-stage lifecycle reproducible and restart-safe without a background worker. The API's SSE stream checks order snapshots every two seconds and pushes changes; an idle stream gets heartbeats. Authentication is rechecked during order streaming. The browser updates both the order list and chat when a known order changes stage.

This time-derived simulator does not represent a real courier system. In production commerce, status transitions would be persisted events from merchant and delivery integrations.

## Validation and scope

Tests cover session handling, user isolation, malicious inputs, diet/allergens, final-price budgets, distance ETA, closed/foreign restaurants, atomic mutation, confirmation binding/expiry/replay, high-value checkout, lifecycle, real HTTP MCP discovery/calls, multi-turn chat, mock-provider tool gating, import validation, and browser journeys.

The synthetic evaluation runner measures chat → MCP → commerce outcomes. Its report is explicitly separate from the assignment's unseen sample-intent benchmark. Neither a local fixture pass rate nor a mock-provider test establishes live-model reliability. The supplied dataset and live provider credentials remain user-provided integrations.
