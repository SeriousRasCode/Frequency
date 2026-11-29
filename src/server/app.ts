import { Hono } from "hono";
import type { HealthResponse } from "../shared/contracts/health";
import { catalog } from "./routes/catalog";
import { auth } from "./routes/auth";
import { frequencies } from "./routes/frequencies";
import { discovery } from "./routes/discovery";
import { diary } from "./routes/diary";
import { letters } from "./routes/letters";
import { pulse } from "./routes/pulse";
import { admin } from "./routes/admin";
import { matches } from "./routes/matches";

export type Bindings = {
  DB: D1Database;
  ASSETS: Fetcher;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  RATE_LIMIT_SECRET?: string;
};

export const app = new Hono<{ Bindings: Bindings }>();

app.use("/api/*", async (context, next) => {
  const requestId = crypto.randomUUID();
  context.header("X-Request-ID", requestId);
  context.header("Cache-Control", "no-store");
  context.header("X-Content-Type-Options", "nosniff");
  context.header("Referrer-Policy", "no-referrer");
  context.header("X-Frame-Options", "DENY");
  context.header(
    "Content-Security-Policy",
    "default-src 'none'; frame-ancestors 'none'",
  );
  context.header(
    "Permissions-Policy",
    "camera=(), microphone=(), geolocation=()",
  );
  await next();
});

app.get("/api/v1/health", (context) => {
  const response: HealthResponse = { success: true, data: { status: "ok" } };
  return context.json(response);
});
app.route("/api/v1", catalog);
app.route("/api/v1", auth);
app.route("/api/v1", frequencies);
app.route("/api/v1", discovery);
app.route("/api/v1", diary);
app.route("/api/v1", letters);
app.route("/api/v1", pulse);
app.route("/api/v1", admin);
app.route("/api/v1", matches);

app.onError((_error, context) =>
  context.json(
    {
      success: false,
      error: {
        code: "UNAVAILABLE",
        message: "Service temporarily unavailable",
        requestId: context.res.headers.get("X-Request-ID"),
      },
    },
    503,
  ),
);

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
