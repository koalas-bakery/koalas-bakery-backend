import { Hono } from "hono";
import { Resend } from "resend";
import {
  orderInfoValidator,
  orderTrackValidator,
} from "../middleware/validators";
import { getDB } from "../../utils/db";

const orders = new Hono();

orders.post("/track", orderTrackValidator, async (c) => {
  const db = getDB(c);
  const { order_number, email, phone } = c.req.valid("json");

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
    .eq("order_number", order_number)
    .eq("phone", phone)
    .eq("email", email)
    .single();

  if (error) return c.json({ error: "Order not retrieved" }, 500);
  if (!data) {
    return c.json({ error: "Order not found" }, 404);
  }

  return c.json(data, 200);
});

orders.post("", orderInfoValidator, async (c) => {
  const db = getDB(c);
  const body = c.req.valid("json");

  const now = new Date();
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const yy = String(now.getFullYear()).slice(-2);

  const ALPHABET = "23456789ABCDEFGHJKMNPQRSTVWXYZ";
  const randomBytes = new Uint8Array(6);
  crypto.getRandomValues(randomBytes);

  const randomCode = Array.from(randomBytes)
    .map((b) => ALPHABET[b % ALPHABET.length])
    .join("");

  const orderNumber = `KB-${yy}${mm}-${randomCode}`;

  const { error: rpcError } = await db.rpc("place_order", {
    p_order_number: orderNumber,
    p_customer_name: body.customer_name,
    p_phone: body.phone,
    p_email: body.email,
    p_address: body.address,
    p_products: body.products,
  });

  if (rpcError) {
    switch (rpcError.message) {
      case "INSUFFICIENT_STOCK":
        return c.json({ error: "Some items are out of stock" }, 409);

      case "VARIANT_INACTIVE":
        return c.json({ error: "Some items are no longer available" }, 409);

      case "PRODUCT_INACTIVE":
        return c.json({ error: "Some items are no longer available" }, 409);

      case "VARIANT_NOT_FOUND":
        return c.json({ error: "Some items are no longer available" }, 400);

      case "INVALID_PRODUCT_VARIANT":
        return c.json({ error: "Invalid product selection" }, 400);

      case "QUANTITY_LIMIT_EXCEEDED":
        return c.json({ error: "Quantity exceeds the purchase limit" }, 400);

      case "INVALID_QUANTITY":
        return c.json({ error: "Invalid quantity" }, 400);

      case "DUPLICATE_VARIANT":
        return c.json({ error: "Duplicate product variant" }, 400);

      case "INVALID_ORDER":
        return c.json({ error: "Invalid order" }, 400);

      default:
        console.error("place_order RPC failed:", rpcError);
        return c.json({ error: "Order placement failed" }, 500);
    }
  }

  const resend = new Resend(c.env.RESEND_API_KEY);

  const html = `<!doctype html>
    <html lang="en">
      <head>
        <meta name="viewport" content="width=device-width" />
        <meta http-equiv="Content-Type" content="text/html; charset=UTF-8" />
        <link
          href="https://fonts.googleapis.com/css2?family=Fredoka:wght@500&display=swap"
          rel="stylesheet"
        />
        <title>Order Confirmation</title>
        <style>
          @media only screen and (max-width: 600px) {
            .container {
              width: 100% !important;
            }
            .content {
              padding: 40px 24px !important;
            }
            .logo {
              width: 220px !important;
            }
          }
        </style>
      </head>
      <body
        style="
          margin: 0;
          padding: 0;
          background-color: #fff7e9;
          font-family: &quot;Fredoka&quot;, Arial, Helvetica, sans-serif;
          color: #552c1e;
          font-weight: 500;
          font-size: 14px;
        "
      >
        <table
          role="presentation"
          width="100%"
          cellpadding="0"
          cellspacing="0"
          border="0"
          style="background-color: #fff7e9"
        >
          <tr>
            <td align="center" style="padding: 40px 16px">
              <table
                role="presentation"
                width="600"
                cellpadding="0"
                cellspacing="0"
                border="0"
                class="container"
                style="
                  width: 600px;
                  max-width: 600px;
                  background-color: #fff;
                  border-radius: 28px;
                "
              >
                <tr>
                  <td align="center" class="content" style="padding: 60px 40px">
                    <!-- Logo -->
                    <img
                      src="https://assets.koalasbakery.com/logo.svg"
                      alt="Koala's Bakery"
                      class="logo"
                      width="260"
                      style="
                        display: block;
                        width: 260px;
                        max-width: 100%;
                        height: auto;
                        border: 0;
                        margin: 0 auto;
                      "
                    />

                    <!-- Thank you -->
                    <p
                      style="
                        margin: 36px 0 0;
                        font-family: 'Fredoka', Arial, Helvetica, sans-serif;
                        font-size: 14px;
                        line-height: 22px;
                        font-weight: 500;
                        color: #552c1e;
                      "
                    >
                      Thank you for shopping with us!
                    </p>

                    <!-- Tracking -->
                    <p
                      style="
                        margin: 28px 0 0;
                        font-family: 'Fredoka', Arial, Helvetica, sans-serif;
                        font-size: 13px;
                        line-height: 20px;
                        font-weight: 500;
                        color: #552c1e;
                      "
                    >
                      Here is your order number. Use it to track your order.
                    </p>

                    <p
                      style="
                        margin: 6px 0 0;
                        font-family: monospace;
                        font-size: 26px;
                        line-height: 34px;
                        font-weight: 700;
                        letter-spacing: 2px;
                        color: #552c1e;
                      "
                    >
                      ${orderNumber}
                    </p>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
        </table>
      </body>
    </html>
  `;

  const { data, error } = await resend.emails.send({
    from: "Koala's Bakery <orders@koalasbakery.com>",
    to: [body.email],
    subject: `Order #${orderNumber} Confirmed`,
    html: html,
  });

  if (error) {
    console.error("Resend email error", error);
    return c.json(
      { order_number: orderNumber, message: "Failed to send email" },
      201,
    );
  }

  return c.json({ order_number: orderNumber }, 201);

  /*
   * get all products mentioned in body
   * store them in products array one by one
   * mutliply the prices with quantity of individual products then add up all the answers from previous calculation
   * insert new row orders row and return the id for it with generated orderNumber, customer_name, phone, address, and total_price from the recent most calculation
   * insert new order_items rows for each product with newly made order_id and already fetched product_id with its price and the quantity from request body
   */
});

export default orders;
