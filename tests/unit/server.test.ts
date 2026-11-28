import { describe, expect, it } from "vitest";
import { app } from "../../src/server/app";
import { healthResponseSchema } from "../../src/shared/contracts/health";

describe("API foundation", () => {
  it("serves the versioned health contract", async () => {
    const response = await app.request("/api/v1/health");
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("x-request-id")).toBeTruthy();
    expect(healthResponseSchema.parse(await response.json()).data.status).toBe(
      "ok",
    );
  });

  it("keeps unknown API paths as JSON 404s", async () => {
    const response = await app.request("/api/v1/missing");
    expect(response.status).toBe(404);
    const body = (await response.json()) as { error: { code: string } };
    expect(body.error.code).toBe("NOT_FOUND");
  });
});
