import { Hono } from "hono";
import { z } from "zod";
import type { Bindings } from "../app";
import { searchTracks, trackById, taxonomy } from "../repositories/catalog";

export const catalog = new Hono<{ Bindings: Bindings }>();
const id = z.uuid();
catalog.get("/tracks/search", async (c) => {
  const parsed = z
    .object({ q: z.string().trim().min(2).max(100) })
    .safeParse({ q: c.req.query("q") });
  if (!parsed.success)
    return c.json(
      {
        success: false,
        error: {
          code: "INVALID_INPUT",
          message: "Enter at least two characters",
          requestId: c.res.headers.get("X-Request-ID"),
        },
      },
      400,
    );
  const items = await searchTracks(c.env.DB, parsed.data.q);
  return c.json({ success: true, data: { items, nextCursor: null } });
});
catalog.get("/tracks/:id", async (c) => {
  if (!id.safeParse(c.req.param("id")).success) return c.notFound();
  const track = await trackById(c.env.DB, c.req.param("id"));
  return track ? c.json({ success: true, data: track }) : c.notFound();
});
catalog.get("/moods", async (c) =>
  c.json({
    success: true,
    data: {
      items: await taxonomy(
        c.env.DB,
        "moods",
        c.req.query("locale") === "am" ? "am" : "en",
      ),
      nextCursor: null,
    },
  }),
);
catalog.get("/genres", async (c) =>
  c.json({
    success: true,
    data: {
      items: await taxonomy(
        c.env.DB,
        "genres",
        c.req.query("locale") === "am" ? "am" : "en",
      ),
      nextCursor: null,
    },
  }),
);
catalog.post("/tracks/manual", (c) =>
  c.json(
    {
      success: false,
      error: {
        code: "UNAUTHENTICATED",
        message: "A session is required",
        requestId: c.res.headers.get("X-Request-ID"),
      },
    },
    401,
  ),
);
