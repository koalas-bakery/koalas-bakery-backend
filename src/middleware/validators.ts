import { zValidator } from "@hono/zod-validator";
import { z } from "zod";

const uuidSchema = z.object({
  id: z.uuid({ version: "v4" }),
});

const createProductSchema = z.object({
  name: z.string().min(3).max(35),
  description: z.string().min(30).max(90),
  image_key: z.string(),
  type: z.string().min(3).max(12),
  accent_color: z
    .string()
    .regex(
      /^#?[0-9a-fA-F]{6}$/,
      "Must be a valid 6-digit hex color code (e.g., #FF5733)",
    ),
  variants: z
    .array(
      z.object({
        size: z.string().min(1).max(20),
        price: z.number().positive().multipleOf(0.01),
        stock: z.int().nonnegative(),
        max_purchasable_limit: z.int().positive(),
      }),
    )
    .min(1),
});

const updateProductSchema = z
  .object({
    name: z.string().min(3).max(35).optional(),
    description: z.string().min(30).max(90).optional(),
    image_key: z.string().optional(),
    old_image_key: z.string().optional(),
    type: z.string().min(3).max(12).optional(),
    accent_color: z
      .string()
      .regex(
        /^#?[0-9a-fA-F]{6}$/,
        "Must be a valid 6-digit hex color code (e.g., #FF5733)",
      )
      .optional(),
    is_active: z.boolean().optional(),

    variants: z
      .array(
        z.union([
          // Existing variant
          z
            .object({
              variant_id: z.uuid({ version: "v4" }),
              size: z.string().min(1).max(20).optional(),
              price: z.number().positive().multipleOf(0.01).optional(),
              stock: z.int().nonnegative().optional(),
              max_purchasable_limit: z.int().positive().optional(),
              is_active: z.boolean().optional(),
            })
            .refine(
              (data) =>
                Object.entries(data).some(
                  ([key, value]) => key !== "variant_id" && value !== undefined,
                ),
              {
                message:
                  "At least one field must be provided for variant update",
              },
            ),

          // New variant
          z.object({
            size: z.string().min(1).max(20),
            price: z.number().positive().multipleOf(0.01),
            stock: z.int().nonnegative(),
            max_purchasable_limit: z.int().positive(),
          }),
        ]),
      )
      .min(1, "At least one variant must be provided")
      .optional(),
  })
  .refine(
    (data) =>
      (data.image_key && data.old_image_key) ||
      (!data.image_key && !data.old_image_key),
    {
      message: "old_image_key is required when image_key is provided",
      path: ["old_image_key"],
    },
  )
  .refine(
    (data) =>
      Object.keys(data).some((key) => key !== "variants") ||
      data.variants !== undefined,
    {
      message: "At least one field must be provided for update",
    },
  );

const orderSchema = z.object({
  products: z
    .array(
      z.object({
        product_id: z.uuid({ version: "v4" }),
        product_variant_id: z.uuid({ version: "v4" }),
        quantity: z.int().positive(),
      }),
    )
    .min(1)
    .refine(
      (items) => {
        const variantIds = items.map((item) => item.product_variant_id);
        return new Set(variantIds).size === variantIds.length;
      },
      {
        message: "Duplicate product variant. Use quantity instead",
      },
    ),
  customer_name: z.string().min(3),
  phone: z.string().regex(/^\+923\d{9}$/, "Invalid phone number"),
  email: z.email("Enter a valid email address"),
  address: z.string().min(5, "Enter a valid address"),
});

const orderTrackSchema = z.object({
  order_number: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^KB-\d{4}-[2-9A-HJKMNP-Z]{6}$/, "Invalid order number"),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .pipe(z.email("Enter a valid email address")),
  phone: z.string().regex(/^\+923\d{9}$/, "Invalid phone number"),
});

const orderStatusSchema = z.object({
  id: z.uuid({ version: "v4" }),
  status: z.string().max(30),
});

const customerInfoSchema = z.object({
  customer_name: z.string().min(3),
  phone: z.string().regex(/^\+923\d{9}$/, "Invalid phone number"),
});

const pwSchema = z.object({
  pw: z.string().min(6),
});

export const cartQuoteSchema = z.object({
  items: z
    .array(
      z.object({
        product_id: z.uuid({ version: "v4" }),
        product_variant_id: z.uuid({ version: "v4" }),
        quantity: z.int().positive(),
      }),
    )
    .max(50)
    .refine(
      (items) => {
        const variantIds = items.map((item) => item.product_variant_id);
        return new Set(variantIds).size === variantIds.length;
      },
      {
        message: "Duplicate product variant. Use quantity instead",
      },
    ),
});

const errorHook = (result, c) => {
  if (!result.success) {
    const issue =
      result.error.issues[0]?.message || "Invalid request parameters";
    return c.json({ error: issue }, 400);
  }
};

export const cartQuoteValidator = zValidator(
  "json",
  cartQuoteSchema,
  errorHook,
);

export const uuidValidator = zValidator("param", uuidSchema, errorHook);

export const pwValidator = zValidator("json", pwSchema, errorHook);

export const orderStatusValidator = zValidator(
  "param",
  orderStatusSchema,
  errorHook,
);

export const productInfoValidator = zValidator(
  "json",
  createProductSchema,
  errorHook,
);

export const updateProductInfoValidator = zValidator(
  "json",
  updateProductSchema,
  errorHook,
);

export const customerInfoValidator = zValidator(
  "query",
  customerInfoSchema,
  errorHook,
);

export const orderTrackValidator = zValidator(
  "json",
  orderTrackSchema,
  errorHook,
);

export const orderInfoValidator = zValidator("json", orderSchema, errorHook);
