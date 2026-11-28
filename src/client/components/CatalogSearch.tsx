import { useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";

type Track = {
  id: string;
  title: string;
  artists: { id: string; name: string }[];
};
export function CatalogSearch() {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const [tracks, setTracks] = useState<Track[]>([]);
  const [status, setStatus] = useState<
    "idle" | "loading" | "empty" | "error" | "results"
  >("idle");
  async function search(event: React.FormEvent) {
    event.preventDefault();
    if (query.trim().length < 2) return;
    setStatus("loading");
    try {
      const response = await fetch(
        `/api/v1/tracks/search?q=${encodeURIComponent(query.trim())}`,
      );
      if (!response.ok) throw new Error("search failed");
      const payload: { data: { items: Track[] } } = await response.json();
      setTracks(payload.data.items);
      setStatus(payload.data.items.length ? "results" : "empty");
    } catch {
      setStatus("error");
    }
  }
  return (
    <section className="section-page">
      <h1>{t("explore")}</h1>
      <p className="section-intro">
        {t("catalogIntro", {
          defaultValue: "Search the local catalog. Music services are off.",
        })}
      </p>
      <form onSubmit={search}>
        <label htmlFor="catalog-query">
          {t("searchSongs", { defaultValue: "Song or artist" })}
        </label>
        <div className="catalog-search">
          <input
            id="catalog-query"
            minLength={2}
            maxLength={100}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <button type="submit">
            {t("search", { defaultValue: "Search" })}
          </button>
        </div>
      </form>
      {status === "loading" && <p role="status">{t("loading")}</p>}
      {status === "empty" && (
        <p role="status">
          {t("noTracks", {
            defaultValue:
              "No tracks found. Manual entry will open with accounts.",
          })}
        </p>
      )}
      {status === "error" && (
        <p role="alert">
          {t("searchUnavailable", { defaultValue: "Search is unavailable." })}
        </p>
      )}
      {status === "results" && (
        <ul className="track-results">
          {tracks.map((track) => (
            <li key={track.id}>
              <Link to={`/track/${track.id}`}>{track.title}</Link>
              <span>{track.artists.map((a) => a.name).join(", ")}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
