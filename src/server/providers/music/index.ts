export interface TrackMetadata {
  provider: string;
  externalId: string;
  title: string;
  artists: string[];
  album?: string;
  durationMs?: number;
  releaseDate?: string;
  isrc?: string;
  artworkUrl?: string;
  externalLinks: { provider: string; url: string }[];
}
export interface MusicProvider {
  readonly name: string;
  searchTracks(query: string, limit?: number): Promise<TrackMetadata[]>;
  getTrack(externalId: string): Promise<TrackMetadata | null>;
}
export const providersEnabled = false;
export async function reserveProviderSlot(
  db: D1Database,
  provider: string,
  now = Date.now(),
): Promise<boolean> {
  const result = await db
    .prepare(
      "INSERT INTO provider_rate_gate(provider,next_allowed_at) VALUES(?,?) ON CONFLICT(provider) DO UPDATE SET next_allowed_at=excluded.next_allowed_at WHERE provider_rate_gate.next_allowed_at<=?",
    )
    .bind(provider, now + 1000, now)
    .run();
  return result.meta.changes === 1;
}
export class MusicBrainzProvider implements MusicProvider {
  readonly name = "musicbrainz";
  constructor(
    private readonly db: D1Database,
    private readonly userAgent: string,
  ) {}
  private async request(path: string): Promise<unknown | null> {
    if (
      !providersEnabled ||
      !this.userAgent ||
      !(await reserveProviderSlot(this.db, this.name))
    )
      return null;
    try {
      const response = await fetch(`https://musicbrainz.org/ws/2/${path}`, {
        headers: { "User-Agent": this.userAgent, Accept: "application/json" },
        signal: AbortSignal.timeout(3000),
      });
      if (!response.ok) return null;
      return response.json();
    } catch {
      return null;
    }
  }
  private map(recording: unknown): TrackMetadata | null {
    if (!recording || typeof recording !== "object") return null;
    const r = recording as Record<string, unknown>;
    if (typeof r.id !== "string" || typeof r.title !== "string") return null;
    const credits = Array.isArray(r["artist-credit"]) ? r["artist-credit"] : [];
    const artists = credits.flatMap((credit: unknown) =>
      credit &&
      typeof credit === "object" &&
      "name" in credit &&
      typeof credit.name === "string"
        ? [credit.name]
        : [],
    );
    return {
      provider: this.name,
      externalId: r.id,
      title: r.title,
      artists,
      externalLinks: [
        {
          provider: this.name,
          url: `https://musicbrainz.org/recording/${encodeURIComponent(r.id)}`,
        },
      ],
      ...(typeof r.length === "number" ? { durationMs: r.length } : {}),
    };
  }
  async searchTracks(query: string, limit = 20): Promise<TrackMetadata[]> {
    if (query.trim().length < 2) return [];
    const result = await this.request(
      `recording/?query=${encodeURIComponent(query.trim())}&fmt=json&limit=${Math.min(Math.max(1, limit), 20)}`,
    );
    if (
      !result ||
      typeof result !== "object" ||
      !("recordings" in result) ||
      !Array.isArray(result.recordings)
    )
      return [];
    return result.recordings
      .map((r: unknown) => this.map(r))
      .filter((r: TrackMetadata | null): r is TrackMetadata => r !== null);
  }
  async getTrack(externalId: string): Promise<TrackMetadata | null> {
    if (!/^[0-9a-f-]{36}$/i.test(externalId)) return null;
    return this.map(
      await this.request(
        `recording/${encodeURIComponent(externalId)}?fmt=json`,
      ),
    );
  }
}
