import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { confirmAction } from "../lib/confirm";
import { ChoiceSelect } from "./ChoiceSelect";

type Track = {
  id: string;
  title: string;
  artists: { name: string }[];
  links: { provider: string; url: string }[];
};
type Letter = {
  track: Track;
  message: string | null;
  senderDisplayName: string | null;
  expiresAt: number;
};
type Sent = {
  id: string;
  track: Track;
  createdAt: number;
  expiresAt: number;
  revokedAt: number | null;
};
async function csrf() {
  const response = await fetch("/api/v1/auth/csrf", { cache: "no-store" });
  if (!response.ok) throw Error("Sign in first");
  return ((await response.json()) as { data: { csrfToken: string } }).data
    .csrfToken;
}
function artist(track: Track) {
  return track.artists.map((a) => a.name).join(", ");
}

export function Unspoken() {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const [tracks, setTracks] = useState<Track[]>([]);
  const [track, setTrack] = useState<Track | null>(null);
  const [message, setMessage] = useState("");
  const [signed, setSigned] = useState(false);
  const [days, setDays] = useState<1 | 7 | 30>(7);
  const [sent, setSent] = useState<Sent[]>([]);
  const [url, setUrl] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  async function load() {
    const r = await fetch("/api/v1/me/letters", { cache: "no-store" });
    if (r.ok)
      setSent(((await r.json()) as { data: { items: Sent[] } }).data.items);
  }
  useEffect(() => {
    void load();
  }, []);
  async function search(e: React.FormEvent) {
    e.preventDefault();
    const r = await fetch(
      `/api/v1/tracks/search?q=${encodeURIComponent(query.trim())}`,
    );
    if (r.ok)
      setTracks(((await r.json()) as { data: { items: Track[] } }).data.items);
  }
  async function create(e: React.FormEvent) {
    e.preventDefault();
    if (!track) return;
    setBusy(true);
    setStatus("");
    try {
      const r = await fetch("/api/v1/letters", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": await csrf(),
          "Idempotency-Key": crypto.randomUUID(),
        },
        body: JSON.stringify({
          trackId: track.id,
          message,
          signed,
          expiryDays: days,
        }),
        cache: "no-store",
      });
      const body = (await r.json()) as {
        data?: { url: string };
        error?: { message: string };
      };
      if (!r.ok || !body.data)
        throw Error(body.error?.message ?? "Unable to create letter");
      setUrl(body.data.url);
      setStatus(t("letterCreated"));
      await load();
    } catch (error) {
      setStatus(String(error));
    } finally {
      setBusy(false);
    }
  }
  async function revoke(id: string) {
    if (!(await confirmAction(t("revokeConfirm"), t("confirm"), t("cancel"))))
      return;
    const r = await fetch(`/api/v1/letters/${id}`, {
      method: "DELETE",
      headers: { "X-CSRF-Token": await csrf() },
      cache: "no-store",
    });
    if (r.ok) {
      setUrl("");
      setStatus(t("letterRevoked"));
      await load();
    }
  }
  return (
    <section className="section-page compose-page">
      <p className="eyebrow">{t("appName")}</p>
      <h1>{t("unspoken")}</h1>
      <p className="section-intro">{t("letterIntro")}</p>
      <p role="status">{status}</p>
      <form onSubmit={(e) => void search(e)}>
        <label htmlFor="letter-search">{t("searchSongs")}</label>
        <div className="catalog-search">
          <input
            id="letter-search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            minLength={2}
            maxLength={100}
          />
          <button>{t("search")}</button>
        </div>
      </form>
      {tracks.length > 0 && (
        <ul className="track-results">
          {tracks.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                aria-pressed={track?.id === item.id}
                onClick={() => setTrack(item)}
              >
                {item.title} · {artist(item)}
              </button>
            </li>
          ))}
        </ul>
      )}
      <p>
        <Link to="/explore">{t("addTrackManually")}</Link>
      </p>
      <form className="compose-form" onSubmit={(e) => void create(e)}>
        <h2>{track ? `${track.title} · ${artist(track)}` : t("selectSong")}</h2>
        <label htmlFor="letter-message">{t("letterMessage")}</label>
        <textarea
          id="letter-message"
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          maxLength={1000}
        />
        <small>{[...message].length}/500</small>
        <label>
          <input
            type="checkbox"
            checked={signed}
            onChange={(e) => setSigned(e.target.checked)}
          />
          {t("signLetter")}
        </label>
        <label htmlFor="letter-expiry">{t("letterExpiry")}</label>
        <ChoiceSelect
          id="letter-expiry"
          label={t("letterExpiry")}
          value={String(days)}
          onValueChange={(value) => setDays(Number(value) as 1 | 7 | 30)}
          options={[
            { value: "1", label: `1 ${t("day")}` },
            { value: "7", label: `7 ${t("days")}` },
            { value: "30", label: `30 ${t("days")}` },
          ]}
        />
        <p>{t("letterForwardWarning")}</p>
        <button disabled={!track || busy || [...message].length > 500}>
          {t("createLetter")}
        </button>
      </form>
      {url && (
        <div className="active-frequency">
          <h2>{t("privateLink")}</h2>
          <input
            aria-label={t("privateLink")}
            readOnly
            value={url}
            onFocus={(e) => e.currentTarget.select()}
          />
          <button
            type="button"
            onClick={() => void navigator.clipboard.writeText(url)}
          >
            {t("copyLink")}
          </button>
          <p>{t("linkShownOnce")}</p>
        </div>
      )}
      <section>
        <h2>{t("sentLetters")}</h2>
        {sent.length === 0 ? (
          <p>{t("noLetters")}</p>
        ) : (
          <ul>
            {sent.map((item) => (
              <li key={item.id}>
                {item.track?.title} ·{" "}
                {new Date(item.expiresAt).toLocaleDateString()} ·{" "}
                {item.revokedAt ? (
                  t("letterRevoked")
                ) : (
                  <button type="button" onClick={() => void revoke(item.id)}>
                    {t("revokeLetter")}
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </section>
  );
}

export function LetterReceiver() {
  const { token } = useParams();
  const { t } = useTranslation();
  const [letter, setLetter] = useState<Letter | null>(null);
  const [status, setStatus] = useState("");
  const [reason, setReason] = useState("spam");
  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    void fetch(`/api/v1/letters/${encodeURIComponent(token)}`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (r) => {
        if (!r.ok) throw Error();
        setLetter(((await r.json()) as { data: Letter }).data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setStatus(t("letterMissing"));
      });
    return () => controller.abort();
  }, [token, t]);
  async function report() {
    const r = await fetch(
      `/api/v1/letters/${encodeURIComponent(token ?? "")}/report`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason }),
        cache: "no-store",
      },
    );
    setStatus(r.ok ? t("reportSent") : t("reportFailed"));
  }
  return (
    <section className="section-page letter-page">
      <p className="eyebrow">{t("appName")}</p>
      <h1>{t("letter")}</h1>
      {status && <p role="status">{status}</p>}
      {letter && (
        <>
          <h2>{letter.track.title}</h2>
          <p>{artist(letter.track)}</p>
          {letter.message && <blockquote>{letter.message}</blockquote>}
          <p>{letter.senderDisplayName ?? t("anonymous")}</p>
          <p>
            {t("letterExpiry")}:{" "}
            {new Date(letter.expiresAt).toLocaleDateString()}
          </p>
          {letter.track.links.map((link) => (
            <a
              key={link.url}
              href={link.url}
              target="_blank"
              rel="noopener noreferrer"
            >
              {t("listenOn", { provider: link.provider })}
            </a>
          ))}
          <p>
            <Link to="/unspoken">{t("replyWithLetter")}</Link>
          </p>
          <p>{t("replyExplanation")}</p>
          <label htmlFor="letter-report">{t("reportReason")}</label>
          <ChoiceSelect
            id="letter-report"
            label={t("reportReason")}
            value={reason}
            onValueChange={setReason}
            options={["spam", "harassment", "hate", "other"].map((value) => ({
              value,
              label: t(`reason_${value}`),
            }))}
          />
          <button type="button" onClick={() => void report()}>
            {t("report")}
          </button>
        </>
      )}
    </section>
  );
}

export function ShareCard({
  track,
  moods,
  thought,
}: {
  track: Track;
  moods: string[];
  thought: string;
}) {
  const { t } = useTranslation();
  const [size, setSize] = useState<"square" | "story">("square");
  const [status, setStatus] = useState("");
  function exportPng() {
    try {
      const canvas = document.createElement("canvas");
      canvas.width = 1080;
      canvas.height = size === "square" ? 1080 : 1920;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw Error();
      const h = canvas.height;
      ctx.fillStyle = "#0B0B10";
      ctx.fillRect(0, 0, 1080, h);
      ctx.fillStyle = "#8B5CF6";
      ctx.beginPath();
      ctx.arc(840, h * 0.28, 340, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#2DD4BF";
      ctx.beginPath();
      ctx.arc(190, h * 0.72, 180, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#F4F2EE";
      ctx.font = "bold 64px sans-serif";
      ctx.fillText("frequency.", 80, 130);
      ctx.font = "bold 54px sans-serif";
      for (const [i, line] of wrap(ctx, track.title, 900).slice(0, 3).entries())
        ctx.fillText(line, 80, h * 0.48 + i * 72);
      ctx.font = "36px sans-serif";
      for (const [i, line] of wrap(ctx, artist(track), 900)
        .slice(0, 2)
        .entries())
        ctx.fillText(line, 80, h * 0.48 + 240 + i * 48);
      ctx.fillText(moods.join(" · ").slice(0, 60), 80, h - 200);
      if (thought) {
        ctx.font = "30px sans-serif";
        for (const [i, line] of wrap(ctx, thought, 900).slice(0, 3).entries())
          ctx.fillText(line, 80, h - 145 + i * 38);
      }
      canvas.toBlob((blob) => {
        if (!blob) {
          setStatus(t("cardFailed"));
          return;
        }
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `frequency-${size}.png`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        setStatus(t("cardSaved"));
      }, "image/png");
    } catch {
      setStatus(t("cardFailed"));
    }
  }
  return (
    <section className="share-card">
      <h2>{t("shareCard")}</h2>
      <p>{t("cardPrivacy")}</p>
      <div className="card-preview">
        <p>frequency.</p>
        <h3>{track.title}</h3>
        <p>{artist(track)}</p>
        <p>{moods.join(" · ")}</p>
        {thought && <blockquote>{thought}</blockquote>}
      </div>
      <label htmlFor="card-size">{t("cardSize")}</label>
      <ChoiceSelect
        id="card-size"
        label={t("cardSize")}
        value={size}
        onValueChange={(value) => setSize(value as "square" | "story")}
        options={[
          { value: "square", label: "1080 × 1080" },
          { value: "story", label: "1080 × 1920" },
        ]}
      />
      <button type="button" onClick={exportPng}>
        {t("exportCard")}
      </button>
      <p role="status">{status}</p>
    </section>
  );
}
function wrap(ctx: CanvasRenderingContext2D, text: string, max: number) {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (ctx.measureText(candidate).width > max && line) {
      lines.push(line);
      line = word;
    } else line = candidate;
  }
  if (line) lines.push(line);
  return lines;
}
