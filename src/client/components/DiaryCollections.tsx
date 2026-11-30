import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { confirmAction } from "../lib/confirm";
import { ChoiceSelect } from "./ChoiceSelect";

type Track = { id: string; title: string; artists: { name: string }[] };
type Entry = {
  id: string;
  track: Track;
  moods: { id: string; label: string }[];
  thought: string | null;
  privateNote: string | null;
  localDate: string;
  createdAt: number;
  version: number;
  visibility: string;
};
type Summary = {
  month: string;
  timezone: string;
  count: number;
  days: { date: string; count: number }[];
  moods: { id: string; count: number }[];
};
type Collection = {
  id: string;
  title: string;
  tracks: { track: Track; position: number }[];
};
async function data<T>(path: string): Promise<T> {
  const r = await fetch(`/api/v1${path}`, { cache: "no-store" });
  if (!r.ok)
    throw Error(
      r.status === 401
        ? "Start a guest session in You first."
        : "Could not load your private space.",
    );
  return ((await r.json()) as { data: T }).data;
}
async function change<T>(
  path: string,
  method: string,
  value?: object,
): Promise<T> {
  const token = await data<{ csrfToken: string }>("/auth/csrf");
  const r = await fetch(`/api/v1${path}`, {
    method,
    cache: "no-store",
    headers: {
      "X-CSRF-Token": token.csrfToken,
      ...(value ? { "Content-Type": "application/json" } : {}),
    },
    body: value ? JSON.stringify(value) : undefined,
  });
  const body = (await r.json()) as { data?: T; error?: { message: string } };
  if (!r.ok || !body.data) throw Error(body.error?.message ?? "Could not save");
  return body.data;
}
const today = () => new Date().toISOString().slice(0, 7);

export function Diary({ calendar = false }: { calendar?: boolean }) {
  const { t } = useTranslation();
  const [month, setMonth] = useState(today());
  const [summary, setSummary] = useState<Summary | null>(null);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [mood, setMood] = useState("");
  const [track, setTrack] = useState("");
  const [trackQuery, setTrackQuery] = useState("");
  const [trackResults, setTrackResults] = useState<Track[]>([]);
  const [selectedTrack, setSelectedTrack] = useState<Track | null>(null);
  const [moods, setMoods] = useState<{ id: string; label: string }[]>([]);
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const query = useCallback(
    (next?: string) => {
      const q = new URLSearchParams();
      if (from) q.set("from", from);
      if (to) q.set("to", to);
      if (mood) q.set("moodId", mood);
      if (track) q.set("trackId", track);
      if (next) q.set("cursor", next);
      return `/diary?${q}`;
    },
    [from, to, mood, track],
  );
  const load = useCallback(
    async (next?: string) => {
      setLoading(true);
      try {
        const page = await data<{ items: Entry[]; nextCursor: string | null }>(
          query(next),
        );
        setEntries((old) => (next ? [...old, ...page.items] : page.items));
        setCursor(page.nextCursor);
        setMessage("");
      } catch (e) {
        setMessage(String(e));
      } finally {
        setLoading(false);
      }
    },
    [query],
  );
  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    void data<Summary>(`/diary/calendar?month=${month}`)
      .then(setSummary)
      .catch((e) => setMessage(String(e)));
  }, [month]);
  useEffect(() => {
    void data<{ items: { id: string; label: string }[] }>("/moods")
      .then((v) => setMoods(v.items))
      .catch(() => {});
  }, []);
  async function saveNote(entry: Entry, value: string) {
    try {
      const updated = await change<Entry>(`/frequencies/${entry.id}`, "PATCH", {
        version: entry.version,
        privateNote: value,
      });
      setEntries((rows) =>
        rows.map((row) => (row.id === entry.id ? { ...row, ...updated } : row)),
      );
      setMessage(t("saved"));
    } catch (e) {
      setMessage(String(e));
    }
  }
  async function searchTracks(event: React.FormEvent) {
    event.preventDefault();
    try {
      const result = await data<{ items: Track[] }>(
        `/tracks/search?q=${encodeURIComponent(trackQuery.trim())}`,
      );
      setTrackResults(result.items);
    } catch (e) {
      setMessage(String(e));
    }
  }
  return (
    <section className="section-page diary-page">
      <p className="eyebrow">{t("appName")}</p>
      <h1>{t(calendar ? "calendar" : "diary")}</h1>
      <p className="section-intro">{t("diaryDescription")}</p>
      <nav className="related-links">
        <Link to="/diary">{t("diaryTimeline")}</Link>
        <Link to="/diary/calendar">{t("calendar")}</Link>
        <Link to="/collections">{t("collections")}</Link>
      </nav>
      <label>
        {t("diaryMonth")}{" "}
        <input
          type="month"
          value={month}
          onChange={(e) => setMonth(e.target.value)}
        />
      </label>
      {summary && (
        <section className="diary-summary">
          <h2>{t("monthlySummary")}</h2>
          <p>
            {summary.count} {t("moments")} · {summary.timezone}
          </p>
          {summary.moods.length > 0 && (
            <p>
              {summary.moods
                .map(
                  (x) =>
                    `${moods.find((m) => m.id === x.id)?.label ?? x.id} ${x.count}`,
                )
                .join(" · ")}
            </p>
          )}
        </section>
      )}
      {calendar && summary && (
        <div className="calendar-grid" role="list" aria-label={t("calendar")}>
          {Array.from(
            {
              length: new Date(
                Number(month.slice(0, 4)),
                Number(month.slice(5, 7)),
                0,
              ).getDate(),
            },
            (_, i) => {
              const date = `${month}-${String(i + 1).padStart(2, "0")}`;
              const count =
                summary.days.find((d) => d.date === date)?.count ?? 0;
              return (
                <button
                  type="button"
                  role="listitem"
                  key={date}
                  className={count ? "has-memory" : ""}
                  onClick={() => {
                    setFrom(date);
                    setTo(date);
                  }}
                  aria-label={`${date}: ${count} ${t("moments")}`}
                >
                  {i + 1}
                  <small>{count || ""}</small>
                </button>
              );
            },
          )}
        </div>
      )}
      <div className="diary-filters">
        <label>
          {t("fromDate")}
          <input
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
          />
        </label>
        <label>
          {t("toDate")}
          <input
            type="date"
            value={to}
            onChange={(e) => setTo(e.target.value)}
          />
        </label>
        <label>
          {t("moodFilter")}
          <ChoiceSelect
            label={t("moodFilter")}
            value={mood}
            onValueChange={setMood}
            options={[
              { value: "", label: t("all") },
              ...moods.map((m) => ({ value: m.id, label: m.label })),
            ]}
          />
        </label>
        <form onSubmit={(e) => void searchTracks(e)}>
          <label>
            {t("songFilter")}
            <input
              minLength={2}
              maxLength={100}
              value={trackQuery}
              onChange={(e) => setTrackQuery(e.target.value)}
            />
          </label>
          <button type="submit">{t("search")}</button>
        </form>
        {selectedTrack && (
          <p>
            {t("songFilter")}: {selectedTrack.title}
          </p>
        )}
        {trackResults.length > 0 && (
          <ul className="track-results">
            {trackResults.map((song) => (
              <li key={song.id}>
                <button
                  type="button"
                  onClick={() => {
                    setTrack(song.id);
                    setSelectedTrack(song);
                    setTrackResults([]);
                  }}
                >
                  {song.title} · {song.artists.map((a) => a.name).join(", ")}
                </button>
              </li>
            ))}
          </ul>
        )}
        <button
          type="button"
          onClick={() => {
            setFrom("");
            setTo("");
            setMood("");
            setTrack("");
            setSelectedTrack(null);
            setTrackQuery("");
            setTrackResults([]);
          }}
        >
          {t("clearFilters")}
        </button>
      </div>
      {message && <p role="status">{message}</p>}
      {loading && <p>{t("loading")}</p>}
      {!loading && entries.length === 0 && <p>{t("noDiaryEntries")}</p>}
      <div className="diary-list">
        {entries.map((entry) => (
          <DiaryEntry key={entry.id} entry={entry} onSave={saveNote} />
        ))}
      </div>
      {cursor && (
        <button
          type="button"
          onClick={() => void load(cursor)}
          disabled={loading}
        >
          {t("more")}
        </button>
      )}
    </section>
  );
}
function DiaryEntry({
  entry,
  onSave,
}: {
  entry: Entry;
  onSave: (entry: Entry, value: string) => Promise<void>;
}) {
  const { t } = useTranslation();
  const [note, setNote] = useState(entry.privateNote ?? "");
  const [busy, setBusy] = useState(false);
  useEffect(() => setNote(entry.privateNote ?? ""), [entry.privateNote]);
  return (
    <article className="diary-entry">
      <p className="eyebrow">
        <time dateTime={new Date(entry.createdAt).toISOString()}>
          {entry.localDate}
        </time>{" "}
        · {t(entry.visibility)}
      </p>
      <h2>
        <Link to={`/track/${entry.track.id}`}>{entry.track.title}</Link>
      </h2>
      <p>
        {entry.track.artists.map((a) => a.name).join(", ")} ·{" "}
        {entry.moods.map((m) => m.label).join(" · ")}
      </p>
      {entry.thought && <blockquote>{entry.thought}</blockquote>}
      <label>
        {t("privateNote")}
        <textarea
          maxLength={2000}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </label>
      <button
        type="button"
        disabled={busy || note === (entry.privateNote ?? "")}
        onClick={() => {
          setBusy(true);
          void onSave(entry, note).finally(() => setBusy(false));
        }}
      >
        {t("saveNote")}
      </button>
    </article>
  );
}

export function Collections() {
  const { t } = useTranslation();
  const [items, setItems] = useState<Collection[]>([]);
  const [saved, setSaved] = useState<Track[]>([]);
  const [savedCursor, setSavedCursor] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try {
      const [collections, songs] = await Promise.all([
        data<{ items: Collection[] }>("/collections"),
        data<{ items: Track[]; nextCursor: string | null }>(
          "/saved-tracks?limit=50",
        ),
      ]);
      setItems(collections.items);
      setSaved(songs.items);
      setSavedCursor(songs.nextCursor);
      setMessage("");
    } catch (e) {
      setMessage(String(e));
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  async function act(path: string, method: string, value?: object) {
    setBusy(true);
    try {
      await change(path, method, value);
      await load();
    } catch (e) {
      setMessage(String(e));
    } finally {
      setBusy(false);
    }
  }
  async function moreSaved() {
    if (!savedCursor) return;
    try {
      const next = await data<{ items: Track[]; nextCursor: string | null }>(
        `/saved-tracks?limit=50&cursor=${encodeURIComponent(savedCursor)}`,
      );
      setSaved((old) => [...old, ...next.items]);
      setSavedCursor(next.nextCursor);
    } catch (e) {
      setMessage(String(e));
    }
  }
  return (
    <section className="section-page collections-page">
      <p className="eyebrow">{t("appName")}</p>
      <h1>{t("collections")}</h1>
      <p className="section-intro">{t("collectionsDescription")}</p>
      {message && <p role="status">{message}</p>}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void act("/collections", "POST", { title });
          setTitle("");
        }}
      >
        <label>
          {t("collectionTitle")}
          <input
            required
            maxLength={100}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
        <button disabled={busy}>{t("createCollection")}</button>
      </form>
      <section>
        <h2>{t("savedSongs")}</h2>
        {saved.length === 0 ? (
          <p>{t("noSavedSongs")}</p>
        ) : (
          <ul className="saved-list">
            {saved.map((song) => (
              <li key={song.id}>
                <Link to={`/track/${song.id}`}>{song.title}</Link> ·{" "}
                {song.artists.map((a) => a.name).join(", ")}{" "}
                <button
                  disabled={busy}
                  onClick={() => void act(`/saved-tracks/${song.id}`, "DELETE")}
                >
                  {t("removeSaved")}
                </button>
              </li>
            ))}
          </ul>
        )}
        {savedCursor && (
          <button type="button" onClick={() => void moreSaved()}>
            {t("moreSaved")}
          </button>
        )}
      </section>
      {items.map((collection) => (
        <CollectionEditor
          key={collection.id}
          collection={collection}
          saved={saved}
          busy={busy}
          act={act}
        />
      ))}
    </section>
  );
}
function CollectionEditor({
  collection,
  saved,
  busy,
  act,
}: {
  collection: Collection;
  saved: Track[];
  busy: boolean;
  act: (path: string, method: string, value?: object) => Promise<void>;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState(collection.title);
  const [selected, setSelected] = useState("");
  useEffect(() => setName(collection.title), [collection.title]);
  const base = `/collections/${collection.id}`;
  return (
    <section className="collection-editor">
      <h2>{collection.title}</h2>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void act(base, "PATCH", { title: name });
        }}
      >
        <label>
          {t("collectionTitle")}
          <input
            required
            maxLength={100}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <button disabled={busy || name === collection.title}>
          {t("renameCollection")}
        </button>
      </form>
      <button
        disabled={busy}
        onClick={() => {
          void confirmAction(
            t("deleteCollectionConfirm"),
            t("confirm"),
            t("cancel"),
          ).then((accepted) => {
            if (accepted) void act(base, "DELETE");
          });
        }}
      >
        {t("deleteCollection")}
      </button>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (selected)
            void act(`${base}/tracks`, "POST", { trackId: selected });
          setSelected("");
        }}
      >
        <label>
          {t("addSavedSong")}
          <ChoiceSelect
            label={t("addSavedSong")}
            value={selected}
            onValueChange={setSelected}
            options={[
              { value: "", label: t("selectSong") },
              ...saved
                .filter(
                  (s) => !collection.tracks.some((x) => x.track.id === s.id),
                )
                .map((s) => ({ value: s.id, label: s.title })),
            ]}
          />
        </label>
        <button disabled={busy || !selected}>{t("addTrack")}</button>
      </form>
      <ol>
        {collection.tracks.map(({ track }, index) => (
          <li key={track.id}>
            <Link to={`/track/${track.id}`}>{track.title}</Link> ·{" "}
            {track.artists.map((a) => a.name).join(", ")}{" "}
            <button
              disabled={busy || index === 0}
              onClick={() => {
                const ids = collection.tracks.map((x) => x.track.id);
                [ids[index - 1], ids[index]] = [ids[index]!, ids[index - 1]!];
                void act(`${base}/order`, "PUT", { trackIds: ids });
              }}
              aria-label={`${t("moveUp")} ${track.title}`}
            >
              ↑
            </button>
            <button
              disabled={busy || index === collection.tracks.length - 1}
              onClick={() => {
                const ids = collection.tracks.map((x) => x.track.id);
                [ids[index + 1], ids[index]] = [ids[index]!, ids[index + 1]!];
                void act(`${base}/order`, "PUT", { trackIds: ids });
              }}
              aria-label={`${t("moveDown")} ${track.title}`}
            >
              ↓
            </button>
            <button
              disabled={busy}
              onClick={() => void act(`${base}/tracks/${track.id}`, "DELETE")}
            >
              {t("removeTrack")}
            </button>
          </li>
        ))}
      </ol>
    </section>
  );
}
