import { adminAuth } from "../middleware/auth";
import {
  uuidValidator,
  productInfoValidator,
  updateProductInfoValidator,
  orderStatusValidator,
  pwValidator,
} from "../middleware/validators";
import { deleteCookie, setSignedCookie } from "hono/cookie";
import { Hono } from "hono";
import { getDB } from "../../utils/db";
import { AwsClient } from "aws4fetch";
import moveProductImage from "../helpers/move-product-image";
import { safelyInvalidateMenu } from "../helpers/invalidate-menu";

const admin = new Hono();

const MAX_IMAGE_SIZE = 1024 * 1024; // 1 MiB
const ALLOWED_IMAGE_TYPES = new Set(["image/webp"]);

admin.post("/login", pwValidator, async (c) => {
  const body = c.req.valid("json");

  if (body.pw !== c.env.BAKERY_ADMIN_SECRET) {
    return c.json({ error: "Invalid secret" }, 401);
  }

  await setSignedCookie(
    c,
    "admin_session",
    "authenticated",
    c.env.COOKIE_SIGN_SECRET,
    {
      httpOnly: true,
      // Local Wrangler runs over HTTP, while deployed Workers run over HTTPS.
      // A secure cookie cannot be persisted by a local HTTP browser session.
      secure: new URL(c.req.url).protocol === "https:",
      sameSite: new URL(c.req.url).protocol === "https:" ? "None" : "Lax",
      path: "/",
      maxAge: 60 * 30,
    },
  );

  return c.json(null, 200);
});

admin.delete("/logout", (c) => {
  deleteCookie(c, "admin_session", { path: "/" });
  return c.body(null, 204);
});

admin.get("/products/all", adminAuth, async (c) => {
  const db = getDB(c);

  const { data, error } = await db.from("products").select(
    `
      *,
      product_variants!inner (
        id,
        price,
        stock,
        max_purchasable_limit,
        size,
        is_active
      )
    `,
  );

  if (error) {
    console.error("Supabase Error:", error);
    return c.json({ error: "Failed to retrieve products" }, 500);
  }

  return c.json(data, 200);
});

admin.post("/products/new", adminAuth, productInfoValidator, async (c) => {
  const db = getDB(c);
  const { name, description, image_key, type, accent_color, variants } =
    c.req.valid("json");

  let permanentKey;

  try {
    permanentKey = await moveProductImage(c.env, image_key);
  } catch (error) {
    console.error("Image move failed:", error);

    return c.json({ error: "Failed to process product image" }, 400);
  }

  const { data, error } = await db.rpc("create_product", {
    p_name: name,
    p_description: description,
    p_image_key: permanentKey,
    p_type: type,
    p_accent_color: accent_color,
    p_variants: variants,
  });

  if (error) {
    console.error("create_product failed:", error);

    c.executionCtx.waitUntil(c.env.BUCKET.delete(permanentKey));

    if (error.code === "23505") {
      return c.json({ error: "Product names must be unique" }, 409);
    }

    return c.json({ error: "Failed to create product" }, 500);
  }

  c.executionCtx.waitUntil(c.env.BUCKET.delete(image_key));

  await safelyInvalidateMenu(c.env);

  return c.json(data, 201);
});

admin.patch(
  "products/update/:id",
  adminAuth,
  uuidValidator,
  updateProductInfoValidator,
  async (c) => {
    const db = getDB(c);

    const body = c.req.valid("json");
    const { id } = c.req.valid("param");

    let permanentKey = null;

    // Only move an image if a new temp image was uploaded.
    if (body.image_key) {
      try {
        permanentKey = await moveProductImage(c.env, body.image_key);
      } catch (error) {
        console.error("Image move failed:", error);

        return c.json({ error: "Failed to process product image" }, 400);
      }
    }

    const { data, error } = await db.rpc("update_product", {
      p_product_id: id,
      p_name: body.name,
      p_description: body.description,
      p_image_key: permanentKey,
      p_old_image_key: body.old_image_key,
      p_type: body.type,
      p_is_active: body.is_active,
      p_variants: body.variants ?? null,
    });

    if (error) {
      console.error("update_product failed:", error);

      // DB failed, so remove the newly promoted image.
      if (permanentKey) {
        c.executionCtx.waitUntil(c.env.BUCKET.delete(permanentKey));
      }

      if (error.message === "PRODUCT_NOT_FOUND") {
        return c.json({ error: "Product not found" }, 404);
      }

      if (error.message === "IMAGE_KEY_MISMATCH") {
        if (permanentKey) {
          c.executionCtx.waitUntil(c.env.BUCKET.delete(permanentKey));
        }

        return c.json(
          { error: "Product image has changed. Refresh and try again." },
          409,
        );
      }

      if (error.message === "VARIANT_NOT_FOUND") {
        return c.json({ error: "Variant not found" }, 404);
      }

      if (error.message === "AT_LEAST_ONE_ACTIVE_VARIANT_REQUIRED") {
        return c.json({ error: "At least one variant must be active" }, 400);
      }

      if (error.message === "DUPLICATE_VARIANT_SIZE") {
        return c.json({ error: "Variant sizes must be unique" }, 409);
      }

      if (error.code === "23505") {
        return c.json({ error: "Product names must be unique" }, 409);
      }

      return c.json({ error: "Failed to update product" }, 500);
    }

    if (permanentKey) {
      c.executionCtx.waitUntil(
        Promise.all([
          c.env.BUCKET.delete(body.old_image_key),
          c.env.BUCKET.delete(body.image_key),
        ]),
      );
    }

    if (
      body.name !== undefined ||
      body.description !== undefined ||
      body.image_key !== undefined ||
      body.is_active !== undefined
    ) {
      await safelyInvalidateMenu(c.env);
    }

    return c.json(data, 200);
  },
);

admin.get("/orders/all", adminAuth, async (c) => {
  const db = getDB(c);

  const { data, error } = await db
    .from("orders")
    .select(
      `
    *,
    order_items!inner (
      product_id,
      price_at_time,
      quantity,
      product_variants!inner (
        size
      ),
      products!inner (
        name
      )
    )
  `,
    )
    .order("created_at", { ascending: false })
    .limit(12);

  if (error) return c.json({ error: "Orders not retrieved" }, 500);

  return c.json(data ?? [], 200);
});

admin.patch(
  "/orders/:id/:status",
  adminAuth,
  orderStatusValidator,
  async (c) => {
    const db = getDB(c);

    const { id, status } = c.req.valid("param");

    /**
     * standard order statuses but custom are also allowed
     *
     * placed
     * preparing
     * out for delivery
     * delivered
     * cancelled
     * returned/refunded
     */

    const { data, error } = await db
      .from("orders")
      .update({ status })
      .eq("id", id)
      .select("id");

    if (error) return c.json({ error: "Status update failed" }, 500);
    if (!data || data.length === 0)
      return c.json({ error: "Order not found" }, 404);

    return c.body(null, 200);
  },
);

admin.post("/upload", adminAuth, async (c) => {
  let body;

  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "Invalid request body" }, 400);
  }

  if (
    typeof body.size !== "number" ||
    !Number.isInteger(body.size) ||
    body.size <= 0 ||
    body.size > MAX_IMAGE_SIZE
  ) {
    return c.json({ error: "Invalid image size" }, 400);
  }

  if (typeof body.type !== "string" || !ALLOWED_IMAGE_TYPES.has(body.type)) {
    return c.json({ error: "Invalid image type" }, 400);
  }

  const key = `tmp/${crypto.randomUUID()}.webp`;

  const client = new AwsClient({
    service: "s3",
    region: "auto",
    accessKeyId: c.env.ACCESS_KEY_ID,
    secretAccessKey: c.env.SECRET_ACCESS_KEY,
  });

  const signedRequest = await client.sign(
    new Request(`${c.env.R2_URL}/${key}?X-Amz-Expires=60`, {
      method: "PUT",
      headers: {
        "Content-Type": body.type,
      },
    }),
    {
      aws: {
        signQuery: true,
      },
    },
  );
  console.log(signedRequest.url.toString(), key);

  return c.json({
    upload_url: signedRequest.url.toString(),
    key,
  });
});

export default admin;
