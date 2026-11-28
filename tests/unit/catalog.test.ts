import { describe, expect, it, vi } from "vitest";
import { normalize } from "../../src/server/repositories/catalog";
import {
  MusicBrainzProvider,
  providersEnabled,
} from "../../src/server/providers/music";

describe("catalog fallback", () => {
  it("normalizes whitespace and Unicode without dropping original script", () => {
    expect(normalize("  Café   ሙዚቃ  ")).toBe("café ሙዚቃ");
  });
  it("keeps providers off and makes no upstream request", async () => {
    expect(providersEnabled).toBe(false);
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const provider = new MusicBrainzProvider(
      {} as D1Database,
      "Frequency/0.1 (example@example.com)",
    );
    expect(await provider.searchTracks("tizita")).toEqual([]);
    expect(
      await provider.getTrack("00000000-0000-0000-0000-000000000000"),
    ).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });
});
