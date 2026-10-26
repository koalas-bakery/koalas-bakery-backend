import { createMiddleware } from "hono/factory";
import { getSignedCookie } from "hono/cookie";

export const adminAuth = createMiddleware(async (c, next) => {
  const cookie = await getSignedCookie(
    c,
    c.env.COOKIE_SIGN_SECRET,
    "admin_session",
  );

  if (cookie !== "authenticated") {
    return c.json({ error: "Unauthorized" }, 401);
  }

  await next();
});
