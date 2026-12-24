import { z } from "zod";

// Rules ported from the old src/utils/validationUtils.js, expressed as zod schemas.

export const emailSchema = z.string().trim().email("Please enter a valid email");
export const passwordSchema = z.string().min(6, "Password must be at least 6 characters");
export const phoneSchema = z
  .string()
  .regex(/^[6-9]\d{9}$/, "Please enter a valid 10-digit phone number");
export const priceSchema = z.coerce.number().min(0, "Please enter a valid price");

export const signupSchema = z.object({
  displayName: z.string().trim().min(1, "Name is required"),
  email: emailSchema,
  password: passwordSchema,
});

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Password is required"),
});

export const menuItemSchema = z.object({
  name: z.string().trim().min(1, "Dish name is required"),
  description: z.string().trim().optional(),
  price: priceSchema,
  categoryId: z.string().uuid().optional().nullable(),
  isVeg: z.boolean().optional(),
  isAvailable: z.boolean().optional(),
});

export const tableSchema = z.object({
  name: z.string().trim().min(1, "Table name is required"),
  capacity: z.coerce.number().int().min(1, "Capacity must be at least 1").max(50, "Capacity must be 50 or fewer"),
});

export const guestCheckoutSchema = z.object({
  guestName: z.string().trim().min(1, "Name is required"),
  guestPhone: phoneSchema,
  orderType: z.enum(["dine_in", "takeaway"]),
  tableId: z.string().uuid().optional(),
  tableNumber: z.string().trim().optional(),
});

export const tenantSchema = z.object({
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9-]+$/, "Slug can only contain lowercase letters, numbers, and hyphens"),
  name: z.string().trim().min(1, "Restaurant name is required"),
  address: z.string().trim().optional(),
  phone: phoneSchema.optional().or(z.literal("")),
  brandColor: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, "Must be a hex color like #ff5733")
    .optional()
    .or(z.literal("")),
});

/** Flattens a zod safeParse error into a `{ field: message }` map for form display. */
export function flattenZodErrors(error: z.ZodError) {
  const errors: Record<string, string> = {};
  for (const issue of error.issues) {
    const field = issue.path.join(".");
    if (!errors[field]) errors[field] = issue.message;
  }
  return errors;
}
