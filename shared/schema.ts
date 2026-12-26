import { z } from 'zod';

export const cities = ['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Chennai', 'Pune'] as const;
export const centers: Record<string, { lat: number; lng: number }> = {
  Bengaluru: { lat: 12.9716, lng: 77.5946 }, Mumbai: { lat: 19.076, lng: 72.8777 },
  Delhi: { lat: 28.6139, lng: 77.209 }, Hyderabad: { lat: 17.385, lng: 78.4867 },
  Chennai: { lat: 13.0827, lng: 80.2707 }, Pune: { lat: 18.5204, lng: 73.8567 },
};
export const dietSchema = z.enum(['veg', 'non-veg', 'jain']);
export const allergens = ['peanuts', 'tree_nuts', 'dairy', 'gluten', 'soy', 'sesame', 'eggs', 'fish', 'shellfish'] as const;
export const allergenSchema = z.enum(allergens);
export const locationSchema = z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) });
export const profileSchema = z.object({
  name: z.string().trim().min(1).max(80), address: z.string().trim().min(5).max(300),
  city: z.enum(cities), location: locationSchema, diet: dietSchema,
  allergens: z.array(allergenSchema).max(9), defaultBudget: z.number().int().min(50).max(50000),
});
export const restaurantSchema = z.object({
  id: z.string().min(1), name: z.string().min(1).max(150), city: z.enum(cities),
  cuisine: z.string().min(1).max(80), rating: z.number().min(0).max(5),
  location: locationSchema, isOpen: z.boolean(), description: z.string().max(5000).default(''),
  accent: z.string().regex(/^#[a-fA-F0-9]{6}$/).default('#dce6d5'),
});
export const dishSchema = z.object({
  id: z.string().min(1), restaurantId: z.string().min(1), name: z.string().min(1).max(150),
  cuisine: z.string().min(1), diet: dietSchema, jainFriendly: z.boolean(),
  spiceLevel: z.number().int().min(0).max(5), allergens: z.array(allergenSchema),
  price: z.number().int().min(1).max(50000), prepTime: z.number().int().min(1).max(180),
  rating: z.number().min(0).max(5), available: z.boolean().default(true),
});
export const constraintsSchema = z.object({
  maxTotal: z.number().int().min(1).max(100000).optional(),
  maxEta: z.number().int().min(1).max(180).optional(),
  diet: dietSchema.optional(), excludeAllergens: z.array(allergenSchema).optional(),
  maxSpice: z.number().int().min(0).max(5).optional(),
});
export const searchSchema = z.object({
  query: z.string().max(120).optional(), cuisine: z.string().max(80).optional(),
  maxPrice: z.number().int().positive().optional(), maxEta: z.number().int().positive().optional(),
  minRating: z.number().min(0).max(5).optional(), diet: dietSchema.optional(),
  excludeAllergens: z.array(allergenSchema).optional(), minSpice: z.number().int().min(0).max(5).optional(),
  maxSpice: z.number().int().min(0).max(5).optional(), restaurantId: z.string().optional(),
  limit: z.number().int().min(1).max(100).default(12),
});
export const statuses = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'] as const;
export const cartSchema = z.object({
  version: z.number().int(), items: z.array(z.object({ dishId: z.string(), quantity: z.number().int(), dish: dishSchema, restaurant: restaurantSchema, eta: z.number() })),
  constraints: constraintsSchema, subtotal: z.number(), deliveryFee: z.number(), tax: z.number(), total: z.number(), eta: z.number(),
});
export const previewSchema = z.object({ confirmationId: z.string().uuid(), expiresAt: z.number(), cart: cartSchema, requiresExtraConfirmation: z.boolean(), address: z.string() });
export const orderSchema = z.object({ id: z.string().uuid(), createdAt: z.number(), status: z.enum(statuses), cart: cartSchema, address: z.string(), city: z.string() });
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
