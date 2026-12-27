# Dataset contract

The supplied challenge JSON files are in `data/challenge/`, and the validated catalog is in `data/catalog.json`. Run `npm run data:import -- .\data\challenge --out data/catalog.json` to reimport them, or pass another extracted folder or a single JSON file with `restaurants` and `dishes` arrays. No automatic external download is performed.

The importer accepts canonical keys below, common snake_case aliases, and explicit field mappings via `--map`. See `data/field-map.example.json`. Mapping values can be nested paths such as `location.latitude`. JSON array files may also wrap their array in the matching `restaurants` or `dishes` property. CSV supports quoted commas, multiline values, escaped quotes, CRLF, and a UTF-8 BOM.

## Restaurants

| Field | Meaning |
| --- | --- |
| `id` | Unique nonempty string; numeric source IDs are converted to strings |
| `name` | Display name, 1–150 characters |
| `city` | Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, or Pune; Bangalore and New Delhi aliases supported |
| `cuisine` | Cuisine string; `cuisines` array is joined for display |
| `rating` | Number from 0 to 5 |
| `location.lat`, `location.lng` | Latitude/longitude; root `lat`, `latitude`, `lng`, `longitude`, `lon` aliases supported |
| `isOpen` | Required explicit boolean, 1/0, yes/no, or open/closed; `is_open` alias supported |
| `description` | Optional untrusted text retained in the catalog but excluded from tool results |
| `accent` | Optional six-digit hex color used by the interface |

Restaurant hours are represented by the supplied explicit open flag, not inferred from a timezone or arbitrary opening-hours string. If the dataset supplies schedules instead, normalize them to `isOpen` for this simulator or extend the schedule model before importing.

## Dishes

| Field | Meaning |
| --- | --- |
| `id` | Unique nonempty string |
| `restaurantId` | Existing restaurant ID; `restaurant_id` alias supported |
| `name` | Display name |
| `cuisine` | String; defaults to the linked restaurant's cuisine if absent |
| `diet` | `veg`, `non-veg`, or `jain`; the challenge's `veg_type: egg` is mapped to non-vegetarian |
| `jainFriendly` | Required explicit boolean; `jain_friendly`, `is_jain`, `is_jain_friendly` aliases supported |
| `spiceLevel` | Integer 0–5; `spice_level` alias supported |
| `allergens` | Explicit array, JSON array string, or comma/semicolon/pipe-separated names; use `[]` in JSON or `none` in CSV when empty |
| `price` | Positive **whole rupees**, up to 50,000; `price_inr` alias supported; decimals are rejected rather than silently rounded |
| `prepTime` | Whole minutes, 1–180; `prep_time`, `prep_time_min`, `prep_time_minutes`, `prep_minutes` aliases supported |
| `rating` | Number 0–5 |
| `available` | Boolean; defaults to true if absent |

Canonical allergens: `peanuts`, `tree_nuts`, `dairy`, `gluten`, `soy`, `sesame`, `eggs`, `fish`, `shellfish`. Challenge labels `peanut`, `tree_nut`, and `egg` are normalized. An ambiguous `nuts` label conservatively maps to both peanuts and tree nuts. The importer adds allergens strongly implied by names, including fish for the supplied Fish Fry dishes whose allergen lists are empty. Unknown allergens are rejected. Non-vegetarian dishes marked Jain-friendly are rejected. Duplicate IDs and broken foreign keys are rejected.

Field mappings rename fields only. They do not convert currencies, geocode addresses, or guess spice scales. Normalize unsupported representations explicitly. The supplied 120 restaurants and 3,000 dishes have been imported and validated; the project cannot verify kitchen cross-contamination or undeclared ingredients beyond the supplied fields and explicit name-derived additions.

## Intents

The evaluation runner accepts an array matching `data/intent-format.example.json`; at least 25 cases are required with `--intents`. Each case has an ID, description, optional profile overrides, a sequence of user messages, and explicit expected outcomes. Supported assertions cover order/cart counts, dish name, quantity, maximum total/ETA/spice, reply text, a single clarification question, and the presence of a preview. Every case also checks diet, allergen, city, open-restaurant, budget, ETA, and confirmation constraints after each turn.

Keep the original intent wording and expected outcomes when adapting the assignment's files. Add follow-up user turns such as `yes` only where the expected interaction requires them. This runner does not use an LLM judge to manufacture a success score from arbitrary expected-outcome prose.
