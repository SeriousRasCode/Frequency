import { Hono } from "hono";
import type { HealthResponse } from "../shared/contracts/health";
import { catalog } from "./routes/catalog";

export type Bindings = { DB: D1Database; ASSETS: Fetcher };

export const app = new Hono<{ Bindings: Bindings }>();

app.use("/api/*", async (context, next) => {
  const requestId = crypto.randomUUID();
  context.header("X-Request-ID", requestId);
  context.header("Cache-Control", "no-store");
  await next();
});

app.get("/api/v1/health", (context) => {
  const response: HealthResponse = { success: true, data: { status: "ok" } };
  return context.json(response);
});
app.route("/api/v1", catalog);

app.notFound((context) => {
  if (context.req.path === "/api" || context.req.path.startsWith("/api/")) {
    return context.json(
      {
        success: false,
        error: {
          code: "NOT_FOUND",
          message: "Resource not found",
          requestId:
            context.res.headers.get("X-Request-ID") ?? crypto.randomUUID(),
        },
      },
      404,
    );
  }
  return context.env.ASSETS.fetch(context.req.raw);
});
