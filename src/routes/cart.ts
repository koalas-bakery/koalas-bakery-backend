import { Hono } from "hono";
import { getDB } from "../../utils/db";
import { cartQuoteValidator } from "../middleware/validators";

export const cart = new Hono();

cart.post("/quote", cartQuoteValidator, async (c) => {
  const { items } = c.req.valid("json");

  if (items.length === 0) {
    return c.json({ items: [] }, 200);
  }

  const db = getDB(c);

  const variantIds = items.map((item) => item.product_variant_id);

  const { data, error } = await db
    .from("product_variants")
    .select(
      `
        id,
        product_id,
        price,
        stock,
        max_purchasable_limit,
        size,
        is_active,
        products!inner (
          id,
          name,
          description,
          image_key,
          type,
          is_active
        )
      `,
    )
    .in("id", variantIds)
    .eq("is_active", true)
    .eq("products.is_active", true);

  if (error) {
    console.error("Supabase cart quote error:", error);
    return c.json({ error: "Failed to retrieve cart details" }, 500);
  }

  const variantsById = new Map(
    (data ?? []).map((variant) => [variant.id, variant]),
  );

  const quotedItems = items.map((item) => {
    const variant = variantsById.get(item.product_variant_id);

    if (!variant || variant.product_id !== item.product_id) {
      return {
        ...item,
        status: "UNAVAILABLE" as const,
        product: null,
        variant: null,
        line_total: null,
      };
    }

    const product = Array.isArray(variant.products)
      ? variant.products[0]
      : variant.products;

    if (!product) {
      return {
        ...item,
        status: "UNAVAILABLE" as const,
        product: null,
        variant: null,
        line_total: null,
      };
    }

    let status:
      | "AVAILABLE"
      | "OUT_OF_STOCK"
      | "INSUFFICIENT_STOCK"
      | "QUANTITY_LIMIT_EXCEEDED" = "AVAILABLE";

    if (variant.stock <= 0) {
      status = "OUT_OF_STOCK";
    } else if (item.quantity > variant.stock) {
      status = "INSUFFICIENT_STOCK";
    } else if (item.quantity > variant.max_purchasable_limit) {
      status = "QUANTITY_LIMIT_EXCEEDED";
    }

    const price = Number(variant.price);

    return {
      ...item,
      status,
      product: {
        id: product.id,
        name: product.name,
        description: product.description,
        image_key: product.image_key,
        type: product.type,
      },
      variant: {
        id: variant.id,
        size: variant.size,
        price,
        stock: variant.stock,
        max_purchasable_limit: variant.max_purchasable_limit,
      },
      line_total: price * item.quantity,
    };
  });

  return c.json({ items: quotedItems }, 200);
});

export default cart;
