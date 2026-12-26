import type { z } from 'zod';
import type { profileSchema, restaurantSchema, dishSchema, constraintsSchema, searchSchema } from '@twiggy/validation';
import type { statuses } from '@twiggy/config';

export type Profile = z.infer<typeof profileSchema>;
export type Restaurant = z.infer<typeof restaurantSchema>;
export type Dish = z.infer<typeof dishSchema>;
export type Constraints = z.infer<typeof constraintsSchema>;
export type Search = z.infer<typeof searchSchema>;
export type CartLine = { dishId: string; quantity: number };
export type Catalog = { source: string; restaurants: Restaurant[]; dishes: Dish[] };
export type Cart = {
  version: number; items: (CartLine & { dish: Dish; restaurant: Restaurant; eta: number })[];
  constraints: Constraints; subtotal: number; deliveryFee: number; tax: number; total: number; eta: number;
};
export type Order = { id: string; createdAt: number; status: typeof statuses[number]; cart: Cart; address: string; city: string };
export type Preview = { confirmationId: string; expiresAt: number; cart: Cart; requiresExtraConfirmation: boolean; address: string };
export type ToolEvent = { type: 'tool_start' | 'tool_end'; name: string; args?: unknown; result?: unknown; durationMs?: number; error?: string };
export type ChatEvent = ToolEvent | { type: 'text'; text: string } | { type: 'preview'; preview: Preview } | { type: 'order'; order: Order } | { type: 'done'; mode: string; toolCalls: number; latencyMs: number; costUsd: number | null } | { type: 'error'; message: string };
