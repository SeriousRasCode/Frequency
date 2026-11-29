import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";

type Question = {
  id: string;
  category: "taste" | "emotion" | "genre" | "habit";
  position: number;
  prompt: Record<"en" | "am", string>;
  options: { id: string; en: string; am: string }[];
};
type Challenge = {
  version: number;
  expiresAt: number;
  participantCount: number;
  joined: boolean;
  completed: boolean;
  consent: boolean;
  questions: Question[];
};
type Result = {
  ready: boolean;
  overall?: number;
  categories?: {
    category: string;
    score: number;
    equal: number;
    comparable: number;
  }[];
};
async function csrf() {
  const response = await fetch("/api/v1/auth/csrf", { cache: "no-store" });
  if (!response.ok) throw Error("Sign in first");
  return ((await response.json()) as { data: { csrfToken: string } }).data
    .csrfToken;
}
async function api<T>(path: string, method = "GET", body?: object): Promise<T> {
  const response = await fetch(`/api/v1${path}`, {
    method,
    cache: "no-store",
    headers:
      method === "GET"
        ? {}
        : {
            "X-CSRF-Token": await csrf(),
            ...(body ? { "Content-Type": "application/json" } : {}),
            ...(path === "/matches" && method === "POST"
              ? { "Idempotency-Key": crypto.randomUUID() }
              : {}),
          },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = (await response.json()) as {
    data?: T;
    error?: { message: string };
  };
  if (!response.ok || !data.data)
    throw Error(data.error?.message ?? "Request failed");
  return data.data;
}

export function MatchHome() {
  const { t } = useTranslation();
  const [url, setUrl] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  async function create() {
    setBusy(true);
    setStatus("");
    try {
      const result = await api<{ url: string }>("/matches", "POST");
      setUrl(result.url);
      setStatus(t("matchCreated"));
    } catch (error) {
      setStatus(String(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="section-page match-page">
      <p className="eyebrow">{t("appName")}</p>
      <h1>{t("match")}</h1>
      <p className="section-intro">{t("matchIntro")}</p>
      <p>{t("matchPrivacy")}</p>
      <button type="button" onClick={() => void create()} disabled={busy}>
        {t("createMatch")}
      </button>
      <p role="status">{status}</p>
      {url && (
        <div className="active-frequency">
          <label htmlFor="match-link">{t("matchInvitation")}</label>
          <input
            id="match-link"
            readOnly
            value={url}
            onFocus={(event) => event.currentTarget.select()}
          />
          <button
            type="button"
            onClick={() => void navigator.clipboard.writeText(url)}
          >
            {t("copyLink")}
          </button>
          <p>{t("linkShownOnce")}</p>
          <Link to={new URL(url).pathname}>{t("answerMatch")}</Link>
        </div>
      )}
    </section>
  );
}

export function MatchChallenge() {
  const { token } = useParams();
  const { t, i18n } = useTranslation();
  const locale = i18n.language.startsWith("am") ? "am" : "en";
  const path = `/matches/${encodeURIComponent(token ?? "")}`;
  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [consent, setConsent] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  async function load() {
    const next = await api<Challenge>(path);
    setChallenge(next);
    if (next.joined && next.completed)
      setResult(await api<Result>(`${path}/results`));
  }
  useEffect(() => {
    let active = true;
    void api<Challenge>(path)
      .then(async (next) => {
        if (!active) return;
        setChallenge(next);
        if (next.joined && next.completed)
          setResult(await api<Result>(`${path}/results`));
      })
      .catch(() => {
        if (active) setStatus(t("matchMissing"));
      });
    return () => {
      active = false;
    };
  }, [path, t]);
  async function action(run: () => Promise<void>) {
    setBusy(true);
    setStatus("");
    try {
      await run();
      await load();
    } catch (error) {
      setStatus(String(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="section-page match-page">
      <p className="eyebrow">{t("appName")}</p>
      <h1>{t("match")}</h1>
      <p role="status">{status}</p>
      {challenge && (
        <>
          <p>
            {t("matchExpires")}:{" "}
            {new Date(challenge.expiresAt).toLocaleDateString(locale)}
          </p>
          <p>{t("matchParticipants", { count: challenge.participantCount })}</p>
          {!challenge.joined && (
            <button
              type="button"
              disabled={busy || challenge.participantCount >= 2}
              onClick={() =>
                void action(async () => {
                  await api(`${path}/join`, "POST");
                })
              }
            >
              {t("joinMatch")}
            </button>
          )}
          {challenge.joined && !challenge.completed && (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void action(async () => {
                  await api(`${path}/answers`, "POST", {
                    version: challenge.version,
                    consent: true,
                    answers: challenge.questions.map((question) => ({
                      questionId: question.id,
                      answerId: answers[question.id],
                    })),
                  });
                });
              }}
            >
              {challenge.questions.map((question) => (
                <fieldset key={question.id}>
                  <legend>
                    {question.position}. {question.prompt[locale]}
                  </legend>
                  {question.options.map((option) => (
                    <label key={option.id} className="match-option">
                      <input
                        type="radio"
                        name={question.id}
                        value={option.id}
                        required
                        checked={answers[question.id] === option.id}
                        onChange={() =>
                          setAnswers((prior) => ({
                            ...prior,
                            [question.id]: option.id,
                          }))
                        }
                      />{" "}
                      {option[locale]}
                    </label>
                  ))}
                </fieldset>
              ))}
              <label className="match-consent">
                <input
                  type="checkbox"
                  checked={consent}
                  required
                  onChange={(event) => setConsent(event.target.checked)}
                />{" "}
                {t("matchConsent")}
              </label>
              <p>{t("matchEntertainment")}</p>
              <button
                disabled={
                  busy || !consent || Object.keys(answers).length !== 12
                }
              >
                {t("submitMatch")}
              </button>
            </form>
          )}
          {challenge.joined && challenge.completed && (
            <>
              {result?.ready ? (
                <div className="match-results">
                  <h2>{t("matchResults")}</h2>
                  <p>
                    {t("matchOverall")}: {Math.round(result.overall ?? 0)}%
                  </p>
                  <ul>
                    {result.categories?.map((item) => (
                      <li key={item.category}>
                        {t(`matchCategory_${item.category}`)}:{" "}
                        {Math.round(item.score)}% ({item.equal}/
                        {item.comparable})
                      </li>
                    ))}
                  </ul>
                  <p>{t("matchEntertainment")}</p>
                  <button
                    type="button"
                    onClick={() => {
                      const summary = [
                        `${t("matchOverall")}: ${Math.round(result.overall ?? 0)}%`,
                        ...(result.categories ?? []).map(
                          (item) =>
                            `${t(`matchCategory_${item.category}`)}: ${Math.round(item.score)}%`,
                        ),
                        t("matchEntertainment"),
                      ].join("\n");
                      void navigator.clipboard.writeText(summary).then(
                        () => setStatus(t("matchCopied")),
                        () => setStatus(t("matchCopyFailed")),
                      );
                    }}
                  >
                    {t("copyMatchResult")}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void action(async () => {
                        await api(`${path}/consent`, "DELETE");
                      })
                    }
                  >
                    {t("revokeMatchConsent")}
                  </button>
                </div>
              ) : (
                <p>
                  {challenge.consent
                    ? t("matchWaiting")
                    : t("matchConsentRevoked")}
                </p>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
