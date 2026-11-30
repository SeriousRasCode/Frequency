import { useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ExploreDiscovery } from "./Wavelength";

type Track = {
  id: string;
  title: string;
  artists: { id: string; name: string }[];
};
export function CatalogSearch() {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const [manualTitle, setManualTitle] = useState("");
  const [manualArtist, setManualArtist] = useState("");
  const [manualMessage, setManualMessage] = useState("");
  const [tracks, setTracks] = useState<Track[]>([]);
  const [status, setStatus] = useState<
    "idle" | "loading" | "empty" | "error" | "results"
  >("idle");
  const [manualBusy, setManualBusy] = useState(false);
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
  async function addManual(event: React.FormEvent) {
    event.preventDefault();
    setManualMessage("");
    setManualBusy(true);
    try {
      let csrfResponse = await fetch("/api/v1/auth/csrf", {
        cache: "no-store",
      });
      if (csrfResponse.status === 401) {
        const guestResponse = await fetch("/api/v1/auth/guest", {
          method: "POST",
          cache: "no-store",
        });
        if (!guestResponse.ok) throw new Error(t("manualNeedsGuest"));
        csrfResponse = await fetch("/api/v1/auth/csrf", {
          cache: "no-store",
        });
      }
      if (!csrfResponse.ok) throw new Error(t("manualNeedsGuest"));
      const csrf: { data: { csrfToken: string } } = await csrfResponse.json();
      const response = await fetch("/api/v1/tracks/manual", {
        method: "POST",
        cache: "no-store",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": csrf.data.csrfToken,
        },
        body: JSON.stringify({ title: manualTitle, artists: [manualArtist] }),
      });
      const payload: { data?: Track; error?: { message: string } } =
        await response.json();
      if (!response.ok || !payload.data)
        throw new Error(payload.error?.message ?? t("searchUnavailable"));
      setTracks([payload.data]);
      setStatus("results");
      setManualMessage(t("manualSaved"));
    } catch (error) {
      setManualMessage(
        error instanceof Error ? error.message : t("searchUnavailable"),
      );
    } finally {
      setManualBusy(false);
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
        <div className="catalog-empty" role="status">
          <p>{t("noTracks")}</p>
          <a
            href={`https://musicbrainz.org/search?query=${encodeURIComponent(query.trim())}&type=recording&method=indexed`}
            target="_blank"
            rel="noopener noreferrer"
          >
            {t("searchMusicBrainz")} <span aria-hidden="true">↗</span>
          </a>
          <small>{t("externalSearchNotice")}</small>
        </div>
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
      <form
        id="manual-song"
        onSubmit={(event) => void addManual(event)}
        className="manual-track-form"
      >
        <h2>{t("addTrackManually")}</h2>
        <label htmlFor="manual-title">{t("songTitle")}</label>
        <input
          id="manual-title"
          required
          maxLength={200}
          value={manualTitle}
          onChange={(event) => setManualTitle(event.target.value)}
        />
        <label htmlFor="manual-artist">{t("artistName")}</label>
        <input
          id="manual-artist"
          required
          maxLength={200}
          value={manualArtist}
          onChange={(event) => setManualArtist(event.target.value)}
        />
        <button type="submit" disabled={manualBusy}>
          {t("addTrack")}
        </button>
        {manualMessage && (
          <p role="status">
            {manualMessage} <Link to="/profile">{t("you")}</Link>
          </p>
        )}
      </form>
      <ExploreDiscovery />
    </section>
  );
}
