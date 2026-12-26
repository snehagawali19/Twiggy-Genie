import { z } from 'zod';
import { cities, allergens, statuses } from '@twiggy/config';

export const dietSchema = z.enum(['veg', 'non-veg', 'jain']);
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
export const cartSchema = z.object({
  version: z.number().int(), items: z.array(z.object({ dishId: z.string(), quantity: z.number().int(), dish: dishSchema, restaurant: restaurantSchema, eta: z.number() })),
  constraints: constraintsSchema, subtotal: z.number(), deliveryFee: z.number(), tax: z.number(), total: z.number(), eta: z.number(),
});
export const previewSchema = z.object({ confirmationId: z.string().uuid(), expiresAt: z.number(), cart: cartSchema, requiresExtraConfirmation: z.boolean(), address: z.string() });
export const orderSchema = z.object({ id: z.string().uuid(), createdAt: z.number(), status: z.enum(statuses), cart: cartSchema, address: z.string(), city: z.string() });
