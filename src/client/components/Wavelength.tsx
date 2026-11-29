import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { EmptyState } from "./States";

type Track = {
  id: string;
  title: string;
  album: string | null;
  artists: { id: string; name: string }[];
  links: { provider: string; url: string }[];
};
type Frequency = {
  id: string;
  track: Track;
  moods: { id: string; label: string }[];
  thought: string | null;
  visibility: string;
  author: { displayName: string } | null;
  createdAt: number;
  viewerResonated: boolean;
  relevanceReasons: string[];
};
type Taxon = { id: string; label: string };
async function csrf() {
  const response = await fetch("/api/v1/auth/csrf", { cache: "no-store" });
  if (!response.ok) throw new Error("Start a guest session in You first.");
  const body: { data: { csrfToken: string } } = await response.json();
  return body.data.csrfToken;
}
async function change(
  path: string,
  method: "PUT" | "DELETE" | "POST",
  body?: object,
) {
  const response = await fetch(`/api/v1${path}`, {
    method,
    cache: "no-store",
    headers: {
      "X-CSRF-Token": await csrf(),
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!response.ok) {
    const payload: { error?: { message: string } } = await response.json();
    throw new Error(payload.error?.message ?? "Request failed");
  }
}
function Card({ item, onChange }: { item: Frequency; onChange: () => void }) {
  const { t } = useTranslation();
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState("spam");
  async function act(
    path: string,
    method: "PUT" | "DELETE" | "POST",
    body?: object,
  ) {
    setBusy(true);
    setMessage("");
    try {
      await change(path, method, body);
      onChange();
    } catch (error) {
      setMessage(String(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <article className="discovery-card">
      <p className="eyebrow">{item.author?.displayName ?? t("anonymous")}</p>
      <h2>
        <Link to={`/track/${item.track.id}`}>{item.track.title}</Link>
      </h2>
      <p>
        {item.track.artists.map((a, i) => (
          <span key={a.id}>
            {i > 0 ? ", " : ""}
            <Link to={`/artist/${a.id}`}>{a.name}</Link>
          </span>
        ))}
      </p>
      <p className="discovery-moods">
        {item.moods.map((m) => m.label).join(" · ")}
      </p>
      {item.thought && <blockquote>{item.thought}</blockquote>}
      {item.relevanceReasons.length > 0 && (
        <p className="discovery-reasons">{item.relevanceReasons.join(" · ")}</p>
      )}
      <div className="discovery-actions">
        <button
          disabled={busy}
          aria-pressed={item.viewerResonated}
          onClick={() =>
            void act(
              `/frequencies/${item.id}/resonate`,
              item.viewerResonated ? "DELETE" : "PUT",
            )
          }
        >
          {t(item.viewerResonated ? "unresonate" : "resonate")}
        </button>
        <button
          disabled={busy}
          onClick={() => void act(`/saved-tracks/${item.track.id}`, "PUT")}
        >
          {t("saveSong")}
        </button>
        <button
          disabled={busy}
          onClick={() =>
            void act(`/frequencies/${item.id}/block-author`, "POST")
          }
        >
          {t("blockAuthor")}
        </button>
        <label>
          {t("reportReason")}
          <select
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          >
            {(["spam", "harassment", "hate", "other"] as const).map((value) => (
              <option key={value} value={value}>
                {t(`reason_${value}`)}
              </option>
            ))}
          </select>
        </label>
        <button
          disabled={busy}
          onClick={() =>
            void act("/reports", "POST", {
              targetType: "frequency",
              targetId: item.id,
              reason,
            })
          }
        >
          {t("report")}
        </button>
      </div>
      {message && <p role="status">{message}</p>}
    </article>
  );
}
export function Wavelength({
  compact = false,
  filters = {},
}: {
  compact?: boolean;
  filters?: Record<string, string>;
}) {
  const { t } = useTranslation();
  const [items, setItems] = useState<Frequency[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">(
    "loading",
  );
  const filterKey = JSON.stringify(filters);
  async function load(next: string | null = null) {
    setStatus("loading");
    try {
      const params = new URLSearchParams({
        ...filters,
        limit: compact ? "3" : "20",
      });
      if (next) params.set("cursor", next);
      const response = await fetch(`/api/v1/discover?${params}`, {
        cache: "no-store",
      });
      if (!response.ok) throw new Error();
      const body: { data: { items: Frequency[]; nextCursor: string | null } } =
        await response.json();
      setItems((old) =>
        next ? [...old, ...body.data.items] : body.data.items,
      );
      setCursor(body.data.nextCursor);
      setStatus("ready");
    } catch {
      setStatus("error");
    }
  }
  useEffect(() => {
    void load();
  }, [filterKey]);
  return (
    <section
      className="section-page discovery-page"
      aria-label={t("wavelength")}
    >
      {!compact && (
        <>
          <p className="eyebrow">{t("discoverEyebrow")}</p>
          <h1>{t("wavelength")}</h1>
          <p className="section-intro">{t("wavelengthDescription")}</p>
        </>
      )}
      {status === "loading" && items.length === 0 && (
        <p role="status">{t("loading")}</p>
      )}
      {status === "error" && <p role="alert">{t("frequencyUnavailable")}</p>}
      {status === "ready" && items.length === 0 && (
        <EmptyState
          title={t("noFrequencies")}
          description={t("noFrequenciesDescription")}
          action={{ href: "/explore", label: t("explore") }}
        />
      )}
      <div className="discovery-list">
        {items.map((item) => (
          <Card key={item.id} item={item} onChange={() => void load()} />
        ))}
      </div>
      {cursor && !compact && (
        <button type="button" onClick={() => void load(cursor)}>
          {t("more")}
        </button>
      )}
      {compact && items.length > 0 && <Link to="/wavelength">{t("more")}</Link>}
    </section>
  );
}
export function ExploreDiscovery() {
  const { t, i18n } = useTranslation();
  const [moods, setMoods] = useState<Taxon[]>([]);
  const [genres, setGenres] = useState<Taxon[]>([]);
  const [moodId, setMoodId] = useState("");
  const [genreId, setGenreId] = useState("");
  useEffect(() => {
    for (const [kind, set] of [
      ["moods", setMoods],
      ["genres", setGenres],
    ] as const)
      void fetch(
        `/api/v1/${kind}?locale=${i18n.language.startsWith("am") ? "am" : "en"}`,
      )
        .then((r) => r.json())
        .then((p: { data: { items: Taxon[] } }) => set(p.data.items));
  }, [i18n.language]);
  return (
    <section className="explore-discovery">
      <h2>{t("sharedMoments")}</h2>
      <div className="explore-filters">
        <label>
          {t("moodFilter")}
          <select value={moodId} onChange={(e) => setMoodId(e.target.value)}>
            <option value="">{t("all")}</option>
            {moods.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t("genreFilter")}
          <select value={genreId} onChange={(e) => setGenreId(e.target.value)}>
            <option value="">{t("all")}</option>
            {genres.map((g) => (
              <option key={g.id} value={g.id}>
                {g.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <Wavelength
        filters={{
          ...(moodId ? { moodId } : {}),
          ...(genreId ? { genreId } : {}),
        }}
      />
    </section>
  );
}
export function CatalogDetail({ kind }: { kind: "track" | "artist" }) {
  const { id } = useParams();
  const { t } = useTranslation();
  const [track, setTrack] = useState<Track | null>(null);
  const [artist, setArtist] = useState<{ id: string; name: string } | null>(
    null,
  );
  const [tracks, setTracks] = useState<Track[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "error">(
    "loading",
  );
  const [message, setMessage] = useState("");
  useEffect(() => {
    setStatus("loading");
    const base = `/api/v1/${kind}s/${id}`;
    void Promise.all([
      fetch(base).then((r) => {
        if (!r.ok) throw Error();
        return r.json();
      }),
      ...(kind === "artist"
        ? [fetch(`${base}/tracks`).then((r) => r.json())]
        : []),
    ])
      .then((values) => {
        if (kind === "track") setTrack(values[0].data);
        else {
          setArtist(values[0].data);
          setTracks(values[1].data.items);
        }
        setStatus("ready");
      })
      .catch(() => setStatus("error"));
  }, [id, kind]);
  if (status === "loading") return <p role="status">{t("loading")}</p>;
  if (status === "error")
    return (
      <EmptyState
        title={t("nothingHereYet")}
        description={t("trackUnavailable")}
      />
    );
  return (
    <section className="section-page catalog-detail">
      <p className="eyebrow">{t(kind)}</p>
      <h1>{kind === "track" ? track?.title : artist?.name}</h1>
      {track && (
        <>
          <p>
            {track.artists.map((a, i) => (
              <span key={a.id}>
                {i ? ", " : ""}
                <Link to={`/artist/${a.id}`}>{a.name}</Link>
              </span>
            ))}
          </p>
          {track.album && <p>{track.album}</p>}
          <div className="discovery-actions">
            <button
              onClick={() =>
                void change(`/saved-tracks/${track.id}`, "PUT")
                  .then(() => setMessage(t("saved")))
                  .catch((e) => setMessage(String(e)))
              }
            >
              {t("saveSong")}
            </button>
            {track.links.map((link) => (
              <a
                key={link.url}
                href={link.url}
                target="_blank"
                rel="noopener noreferrer"
              >
                {t("listenOn", { provider: link.provider })}
              </a>
            ))}
          </div>
          <p role="status">{message}</p>
          <Wavelength filters={{ trackId: track.id }} />
        </>
      )}
      {artist && (
        <>
          <ul className="track-results">
            {tracks.map((item) => (
              <li key={item.id}>
                <Link to={`/track/${item.id}`}>{item.title}</Link>
              </li>
            ))}
          </ul>
          <Wavelength filters={{ artistId: artist.id }} />
        </>
      )}
    </section>
  );
}
