# HTTP and MCP API

Development API base: `http://127.0.0.1:3001`. Production serves the web app and API from the same origin. JSON bodies have a 32 KB limit. All endpoints except health, signup, and login require authentication. Use the browser session cookie or an `Authorization: Bearer TOKEN` header. MCP specifically requires a bearer header.

## Endpoints

| Method | Path | Result |
| --- | --- | --- |
| GET | `/api/health` | Catalog provenance/counts, agent mode, health |
| POST | `/api/auth/signup` | `{name,email,password}` → profile and HttpOnly cookie |
| POST | `/api/auth/login` | `{email,password}` → profile and HttpOnly cookie |
| POST | `/api/auth/logout` | Revoke current session |
| GET | `/api/me` | Authenticated user ID and profile |
| PUT | `/api/profile` | Full validated profile; invalidate checkout and prune incompatible cart items |
| POST | `/api/auth/mcp-token` | Issue a seven-day token; requires a browser-kind session |
| DELETE | `/api/auth/mcp-token` | Revoke all MCP tokens for the authenticated user |
| GET | `/api/restaurants` | Search open restaurants with safe matching dishes |
| GET | `/api/restaurants/:id/menu` | Safe available menu for a restaurant in the user's city |
| GET | `/api/dishes` | Search safe available dishes |
| GET | `/api/cart` | Lines, constraints, all charges, total, and ETA |
| GET | `/api/orders` | Most recent 50 own orders and current lifecycle statuses |
| GET | `/api/orders/:id` | One own order; foreign IDs return 404 |
| POST | `/api/tools/:name` | Invoke the same validated tool operation over JSON |
| POST | `/api/chat` | `{message}` → SSE `data` events |
| GET | `/api/events` | SSE `orders` events and keepalive comments |
| POST | `/mcp` | Official SDK stateless Streamable HTTP JSON-RPC endpoint |

Search filters: `query`, `cuisine`, `maxPrice`, `maxEta`, `minRating`, `diet`, `excludeAllergens`, `minSpice`, `maxSpice`, `restaurantId`, `limit` (1–100, default 12). Query-string numeric values are parsed. `excludeAllergens` can be comma-separated. `maxPrice` is the dish's price; search results include `totalForOne` for the delivered amount. Cart `maxTotal` is always the full delivered total. The restaurant search also applies the minimum rating to the restaurant.

The full profile shape is `{ name, address, city, location: {lat,lng}, diet, allergens, defaultBudget }`. Coordinates must be within 50 km of the chosen city centre. City selection changes coordinates to its centre; the user can supply precise delivery coordinates separately. No address geocoding is performed.

## Tool inputs

All successful MCP tools return `{ data: ... }` as structured content and matching text content. REST tool routes return the `data` value directly. Query/list tools expose concrete result schemas via MCP discovery; see `packages/validation/src/index.ts`, `packages/types/src/index.ts`, and `apps/api/src/tools.ts`.

| Tool | Input |
| --- | --- |
| `get_profile`, `get_cart`, `clear_cart`, `preview_order`, `list_orders`, `get_preferences` | `{}` |
| `update_profile` | Complete profile |
| `search_restaurants`, `search_dishes` | Search filters |
| `get_menu` | `{ restaurantId }` |
| `set_cart_constraints` | Any of `{ maxTotal, maxEta, diet, excludeAllergens, maxSpice }`; merges with active constraints |
| `add_to_cart` | `{ dishId, quantity: 1 }` |
| `update_cart_item` | `{ dishId, quantity }`; zero removes |
| `replace_cart_item` | `{ dishId, replacementId }`; atomic, quantity preserved |
| `acknowledge_high_value` | `{ confirmationId, userConfirmed: true }` |
| `place_order` | `{ confirmationId, userConfirmed: true, highValueToken? }` |
| `get_order` | `{ orderId }` |

## Checkout sequence

1. Call `add_to_cart` with an ID obtained from search/menu.
2. Call `preview_order`. Show its cart, total, ETA, delivery address, and expiry to the user.
3. Wait for an explicit affirmative response.
4. At ₹2,000 or below, call `place_order` with that preview's `confirmationId` and `userConfirmed: true`.
5. Above ₹2,000, first call `acknowledge_high_value`, show its warning, and wait for a **second** affirmative response. Then pass the returned `highValueToken` to `place_order`.

Preview IDs expire after five minutes, are single-use, belong to one user, and are invalidated by cart/profile/catalog changes. Never reuse an old ID after a mutation. The actual order and cart reset are transactional.

## Chat event types

- `tool_start`: tool name and arguments.
- `tool_end`: tool name, duration, and result or error.
- `text`: a reply chunk.
- `preview`: complete checkout preview.
- `order`: placed or queried order.
- `error`: user-facing failure; no stack or provider key.
- `done`: agent mode, tool calls, latency, and known cost or `null`.

Order SSE sends `event: orders` with a JSON array of this user's orders. Both streams use `text/event-stream` and disable proxy buffering. Chat turns are serialized per user; a concurrent turn receives 409. Per-user serialization is process-local.

Errors return `{error, code?}` with HTTP 400 for validation/constraint failures, 401 for missing/expired authentication, 403 for rejected origins/hosts or forbidden token issuance, 404 for unavailable resources, 409 for stale checkout/conflicting state, and 429 for rate limits. MCP tool failures use `isError: true` without claiming a successful output.
