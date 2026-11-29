import { Hono } from "hono";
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
    const result = await pulseToday(c.env.DB);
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
