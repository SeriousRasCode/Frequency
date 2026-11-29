import { Hono } from "hono";
import { z } from "zod";
import type { Bindings } from "../app";
import {
  createManualTrack,
  normalize,
  searchTracks,
  trackById,
  taxonomy,
} from "../repositories/catalog";
import { current, mutation } from "./auth";
import { boundedJson, fail, sha256 } from "../services/security";
import { takeRateLimit } from "../repositories/auth";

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
catalog.get("/artists/:id", async (c) => {
  if (!id.safeParse(c.req.param("id")).success) return c.notFound();
  const artist = await c.env.DB.prepare(
    "SELECT id,name FROM artists WHERE id=? LIMIT 1",
  )
    .bind(c.req.param("id"))
    .first<{ id: string; name: string }>();
  return artist ? c.json({ success: true, data: artist }) : c.notFound();
});
catalog.get("/artists/:id/tracks", async (c) => {
  if (!id.safeParse(c.req.param("id")).success) return c.notFound();
  const rows = await c.env.DB.prepare(
    "SELECT t.id FROM track_artists ta JOIN tracks t ON t.id=ta.track_id WHERE ta.artist_id=? AND t.status='active' ORDER BY t.normalized_title,t.id LIMIT 50",
  )
    .bind(c.req.param("id"))
    .all<{ id: string }>();
  const items = (
    await Promise.all(rows.results.map((r) => trackById(c.env.DB, r.id)))
  ).filter((v): v is NonNullable<typeof v> => v !== null);
  return c.json({ success: true, data: { items, nextCursor: null } });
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
const manualInput = z
  .object({
    title: z.string().trim().min(1).max(200),
    artists: z.array(z.string().trim().min(1).max(200)).min(1).max(5),
    album: z.string().trim().min(1).max(200).optional(),
    link: z
      .object({
        provider: z.enum(["spotify", "youtube", "apple", "bandcamp"]),
        url: z.url(),
      })
      .optional(),
  })
  .strict();
const linkHosts: Record<string, string[]> = {
  spotify: ["open.spotify.com"],
  youtube: ["youtube.com", "www.youtube.com", "music.youtube.com", "youtu.be"],
  apple: ["music.apple.com"],
  bandcamp: ["bandcamp.com"],
};
catalog.post("/tracks/manual", async (c) => {
  const session = await current(c);
  const error = await mutation(c, session);
  if (error) return error;
  let parsed;
  try {
    parsed = manualInput.safeParse(await boundedJson(c));
  } catch {
    return fail(c, 400, "INVALID_INPUT", "Invalid JSON body");
  }
  if (!parsed.success)
    return fail(c, 400, "INVALID_INPUT", "Invalid track details");
  const value = parsed.data;
  if (new Set(value.artists.map(normalize)).size !== value.artists.length)
    return fail(c, 400, "INVALID_INPUT", "Artists must be unique");
  if (value.link) {
    const url = new URL(value.link.url);
    const allowed = linkHosts[value.link.provider]?.some(
      (host) =>
        url.hostname === host ||
        (host === "bandcamp.com" && url.hostname.endsWith(".bandcamp.com")),
    );
    if (url.protocol !== "https:" || !allowed || url.username || url.password)
      return fail(c, 400, "INVALID_LINK", "Use an approved HTTPS music link");
  }
  const bucket = `manual:${await sha256(session!.userId)}`;
  if (!(await takeRateLimit(c.env.DB, bucket, 10, 60 * 60 * 1000))) {
    c.header("Retry-After", "3600");
    return fail(c, 429, "RATE_LIMITED", "Try again later");
  }
  const track = await createManualTrack(c.env.DB, value);
  return c.json({ success: true, data: track }, 201);
});
