import { Hono } from "hono";
import { getDB } from "../../utils/db";

const products = new Hono();

products.get("", async (c) => {
  const db = getDB(c);

  const { data, error } = await db
    .from("products")
    .select(
      `
        id,
        name,
        description,
        image_key,
        accent_color
      `,
    )
    .eq("is_active", true);

  if (error) {
    console.error("Supabase Error:", error);
    return c.json({ error: "Failed to retrieve products" }, 500);
  }
  
  return c.json(data, 200);
});

products.get("/:slug", async (c) => {
  const db = getDB(c);

  const slug = c.req.param("slug");

  const productName = slug.replace(/-/g, " ");

  const { data, error } = await db
    .from("products")
    .select(
      `
        id,
        name,
        description,
        image_key,
        type,
        accent_color,
        product_variants!inner (
          id,
          price,
          stock,
          max_purchasable_limit,
          size
        )
      `,
    )
    .ilike("name", productName)
    .eq("is_active", true)
    .eq("product_variants.is_active", true)
    .maybeSingle();

  if (error) {
    console.error("Supabase Error:", error);
    return c.json({ error: "Failed to retrieve product" }, 500);
  }

  return c.json(data, 200);
});

export default products;
