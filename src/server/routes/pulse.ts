import { Hono } from "hono";
import { z } from "zod";
import type { Bindings } from "../app";
import { pulseToday } from "../repositories/pulse";
import { fail } from "../services/security";

export const pulse = new Hono<{ Bindings: Bindings }>();
for (const [path, key] of [
  ["/pulse/today", null],
  ["/pulse/tracks", "tracks"],
  ["/pulse/genres", "genres"],
  ["/pulse/countries", "countries"],
] as const) {
  pulse.get(path, async (c) => {
    const locale = z
      .enum(["en", "am"])
      .safeParse(c.req.query("locale") ?? "en");
    if (!locale.success) return fail(c, 400, "INVALID_INPUT", "Invalid locale");
    const result = await pulseToday(c.env.DB, Date.now(), locale.data);
    if (!result)
      return fail(
        c,
        503,
        "AGGREGATE_UNAVAILABLE",
        "Pulse is temporarily unavailable",
      );
    return c.json({
      success: true,
      data: key
        ? {
            date: result.date,
            through: result.through,
            minimumContributors: result.minimumContributors,
            items: result[key],
          }
        : result,
    });
  });
}
