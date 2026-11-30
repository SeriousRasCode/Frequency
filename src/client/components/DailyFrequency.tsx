import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { confirmAction } from "../lib/confirm";
import { ChoiceSelect } from "./ChoiceSelect";
import { useTranslation } from "react-i18next";
import { ShareCard } from "./Unspoken";
import {
  clearComposeDraft,
  readComposeDraft,
  saveComposeDraft,
} from "../lib/draft";

type Track = { id: string; title: string; artists: { name: string }[] };
type Mood = { id: string; label: string };
type Frequency = {
  id: string;
  track: Track;
  moods: Mood[];
  thought: string | null;
  visibility: "public" | "anonymous" | "private";
  privateNote: string | null;
  version: number;
  expiresAt: number;
  status: string;
};
async function token() {
  const response = await fetch("/api/v1/auth/csrf", { cache: "no-store" });
  if (!response.ok) throw new Error("Start a guest session in You first.");
  const body: { data: { csrfToken: string } } = await response.json();
  return body.data.csrfToken;
}
export function DailyFrequency() {
  const { t, i18n } = useTranslation();
  const [initialDraft] = useState(readComposeDraft);
  const [offline, setOffline] = useState(() => !navigator.onLine);
  const [active, setActive] = useState<Frequency | null>(null);
  const [trackQuery, setTrackQuery] = useState("");
  const [tracks, setTracks] = useState<Track[]>([]);
  const [searchState, setSearchState] = useState<
    "idle" | "loading" | "empty" | "results" | "error"
  >("idle");
  const [track, setTrack] = useState<Track | null>(initialDraft?.track ?? null);
  const [moods, setMoods] = useState<Mood[]>([]);
  const [selected, setSelected] = useState<string[]>(
    initialDraft?.moodIds ?? [],
  );
  const [thought, setThought] = useState(initialDraft?.thought ?? "");
  const [visibility, setVisibility] = useState<
    "public" | "anonymous" | "private"
  >(initialDraft?.visibility ?? "anonymous");
  const [note, setNote] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const update = () => setOffline(!navigator.onLine);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  useEffect(() => {
    saveComposeDraft({ track, moodIds: selected, thought, visibility });
  }, [track, selected, thought, visibility]);
  useEffect(() => {
    void fetch(
      `/api/v1/moods?locale=${i18n.language.startsWith("am") ? "am" : "en"}`,
    )
      .then((r) => r.json())
      .then((p: { data: { items: Mood[] } }) => setMoods(p.data.items))
      .catch(() => setMessage(t("frequencyUnavailable")));
  }, [i18n.language, t]);
  useEffect(() => {
    void fetch("/api/v1/frequencies/active", { cache: "no-store" })
      .then(async (r) =>
        r.ok ? ((await r.json()) as { data: Frequency | null }).data : null,
      )
      .then(setActive)
      .catch(() => {});
  }, []);
  async function search(event: React.FormEvent) {
    event.preventDefault();
    setMessage("");
    setSearchState("loading");
    try {
      const response = await fetch(
        `/api/v1/tracks/search?q=${encodeURIComponent(trackQuery.trim())}`,
      );
      if (!response.ok) throw Error();
      const p: { data: { items: Track[] } } = await response.json();
      setTracks(p.data.items);
      setSearchState(p.data.items.length ? "results" : "empty");
    } catch {
      setSearchState("error");
    }
  }
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!track || selected.length < 1) return;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/v1/frequencies", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": await token(),
          "Idempotency-Key": crypto.randomUUID(),
        },
        body: JSON.stringify({
          trackId: track.id,
          moodIds: selected,
          thought,
          visibility,
        }),
        cache: "no-store",
      });
      const p: { data?: Frequency; error?: { message: string } } =
        await response.json();
      if (!response.ok || !p.data)
        throw Error(p.error?.message ?? "Publish failed");
      setActive(p.data);
      clearComposeDraft();
      setMessage(t("frequencyPublished"));
    } catch (error) {
      setMessage(String(error));
    } finally {
      setBusy(false);
    }
  }
  async function saveEdit() {
    if (!active) return;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(`/api/v1/frequencies/${active.id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": await token(),
        },
        body: JSON.stringify({
          version: active.version,
          thought,
          visibility,
          privateNote: note,
          moodIds: selected.length ? selected : active.moods.map((m) => m.id),
        }),
        cache: "no-store",
      });
      const p: { data?: Frequency; error?: { message: string } } =
        await response.json();
      if (!response.ok || !p.data)
        throw Error(p.error?.message ?? "Save failed");
      setActive(p.data);
      setMessage(t("saved"));
    } catch (error) {
      setMessage(String(error));
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    if (
      !active ||
      !(await confirmAction(
        t("deleteFrequencyConfirm"),
        t("confirm"),
        t("cancel"),
      ))
    )
      return;
    setBusy(true);
    try {
      const response = await fetch(`/api/v1/frequencies/${active.id}`, {
        method: "DELETE",
        headers: { "X-CSRF-Token": await token() },
        cache: "no-store",
      });
      if (!response.ok) throw Error();
      setActive(null);
      setMessage(t("frequencyDeleted"));
    } catch {
      setMessage(t("frequencyUnavailable"));
    } finally {
      setBusy(false);
    }
  }
  function editCurrent() {
    if (!active) return;
    setTrack(active.track);
    setSelected(active.moods.map((m) => m.id));
    setThought(active.thought ?? "");
    setVisibility(active.visibility);
    setNote(active.privateNote ?? "");
  }
  return (
    <section
      className="section-page compose-page"
      aria-labelledby="compose-title"
    >
      <p className="eyebrow">{t("appName")}</p>
      <h1 id="compose-title">{t("create")}</h1>
      <p className="section-intro">{t("composeIntro")}</p>
      <p className="draft-notice">{t("localDraftNotice")}</p>
      {message && <p role="status">{message}</p>}
      {active && (
        <section className="active-frequency">
          <h2>{t("activeFrequency")}</h2>
          <p>
            {active.track.title} ·{" "}
            {active.track.artists.map((a) => a.name).join(", ")}
          </p>
          <p>{active.moods.map((m) => m.label).join(" · ")}</p>
          {active.thought && <blockquote>{active.thought}</blockquote>}
          <p>
            {t("visibility")}: {t(active.visibility)} ·{" "}
            {new Date(active.expiresAt).toLocaleString()}
          </p>
          <button type="button" onClick={editCurrent}>
            {t("editFrequency")}
          </button>
          <button type="button" onClick={() => void remove()} disabled={busy}>
            {t("deleteFrequency")}
          </button>
        </section>
      )}
      <form onSubmit={(e) => void search(e)}>
        <label htmlFor="frequency-track-search">
          {t("searchSongs", { defaultValue: "Song or artist" })}
        </label>
        <div className="catalog-search">
          <input
            id="frequency-track-search"
            minLength={2}
            maxLength={100}
            value={trackQuery}
            onChange={(e) => setTrackQuery(e.target.value)}
          />
          <button type="submit">
            {t("search", { defaultValue: "Search" })}
          </button>
        </div>
      </form>
      {searchState === "loading" && <p role="status">{t("loading")}</p>}
      {searchState === "empty" && <p role="status">{t("noTracks")}</p>}
      {searchState === "error" && <p role="alert">{t("searchUnavailable")}</p>}
      {tracks.length > 0 && (
        <ul className="track-results">
          {tracks.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                onClick={() => setTrack(item)}
                aria-pressed={track?.id === item.id}
              >
                {item.title} · {item.artists.map((a) => a.name).join(", ")}
              </button>
            </li>
          ))}
        </ul>
      )}
      <p>
        <Link to="/explore#manual-song">{t("addTrackManually")}</Link>
      </p>
      <form className="compose-form" onSubmit={(e) => void submit(e)}>
        <h2>{t("selectedSong")}</h2>
        <p>
          {track
            ? `${track.title} · ${track.artists.map((a) => a.name).join(", ")}`
            : t("selectSong")}
        </p>
        <fieldset>
          <legend>{t("chooseMoods")}</legend>
          <div className="mood-options">
            {moods.map((m) => (
              <label key={m.id}>
                <input
                  type="checkbox"
                  checked={selected.includes(m.id)}
                  onChange={(e) =>
                    setSelected((current) =>
                      e.target.checked
                        ? [...current, m.id]
                        : current.filter((id) => id !== m.id),
                    )
                  }
                  disabled={!selected.includes(m.id) && selected.length >= 3}
                />
                {m.label}
              </label>
            ))}
          </div>
        </fieldset>
        <label htmlFor="frequency-thought">{t("thoughtOptional")}</label>
        <textarea
          id="frequency-thought"
          value={thought}
          onChange={(e) => setThought(e.target.value)}
          maxLength={600}
        />
        <small>{[...thought].length}/300</small>
        <label htmlFor="frequency-visibility">{t("visibility")}</label>
        <ChoiceSelect
          id="frequency-visibility"
          label={t("visibility")}
          value={visibility}
          onValueChange={(value) => setVisibility(value as typeof visibility)}
          options={[
            { value: "anonymous", label: t("anonymous") },
            { value: "private", label: t("private") },
            { value: "public", label: t("public") },
          ]}
        />
        <p>{t(`visibility_${visibility}`)}</p>
        <div className="frequency-preview">
          <h2>{t("preview")}</h2>
          <p>{track?.title ?? t("selectSong")}</p>
          <p>
            {selected
              .map((id) => moods.find((m) => m.id === id)?.label)
              .join(" · ")}
          </p>
          <blockquote>{thought}</blockquote>
        </div>
        <button
          type="submit"
          disabled={
            busy ||
            offline ||
            !track ||
            selected.length < 1 ||
            [...thought].length > 300
          }
        >
          {t(active ? "replaceFrequency" : "publishFrequency")}
        </button>
        {active && (
          <>
            <label htmlFor="frequency-note">{t("privateNote")}</label>
            <textarea
              id="frequency-note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={2000}
            />
            <button
              type="button"
              onClick={() => void saveEdit()}
              disabled={busy}
            >
              {t("saveEdit")}
            </button>
          </>
        )}
      </form>
      {track && (
        <ShareCard
          track={{ ...track, links: [] }}
          moods={selected.map(
            (id) => moods.find((m) => m.id === id)?.label ?? id,
          )}
          thought={thought}
        />
      )}
    </section>
  );
}
