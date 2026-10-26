import { Hono } from "hono";
import { cors } from "hono/cors";
import { HTTPException } from "hono/http-exception";
import products from "./routes/products";
import orders from "./routes/orders";
import admin from "./routes/admin";
import cart from "./routes/cart";

const app = new Hono();

// 1. CORS Middleware (Applied to all /api routes)
// app.use(
//   "/api/*",
//   cors({
//     origin: (origin, c) =>
//       [c.env.FRONTEND_URL, "http://localhost:3000"].includes(origin)
//         ? origin
//         : "",
//     credentials: true,
//     allowMethods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
//     allowHeaders: ["Content-Type", "Authorization"],
//   }),
// );
app.use(
  "/api/*",
  cors({
    origin: (origin, c) => {
      const allowedOrigins = [c.env.FRONTEND_URL];

      return allowedOrigins.includes(origin) ? origin : "";
    },

    credentials: true,

    allowMethods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],

    allowHeaders: ["Content-Type", "Authorization"],

    maxAge: 86400,
  }),
);

// 2. Global Error Handler
app.onError((err, c) => {
  if (err instanceof HTTPException) {
    return c.json({ error: err.message }, err.status);
  }
  console.error("Unhandled Error:", err);
  return c.json({ error: "Internal Server Error" }, 500);
});

// 3. Global 404 Handler (Standardized JSON response)
app.notFound((c) => {
  return c.json({ error: "Route Not Found" }, 404);
});

// 4. Routes
app.get("/", (c) => c.text("Koalas Bakery API"));

app.route("/api/products", products);
app.route("/api/orders", orders);
app.route("/api/admin", admin);
app.route("/api/cart", cart);

export default app;
