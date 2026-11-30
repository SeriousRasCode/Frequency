import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChoiceSelect } from "./ChoiceSelect";

type Group = {
  key: string;
  label: string;
  posts: number;
  contributors: number;
};
type PulseData = {
  date: string;
  through: number;
  minimumContributors: number;
  total: number | null;
  moods: Group[];
  tracks: Group[];
  artists: Group[];
  genres: Group[];
  countries: Group[];
};
type Report = {
  type: "frequency" | "letter";
  id: string;
  targetId: string;
  reason: string;
  createdAt: number;
  content: string | null;
  trackTitle: string;
};
async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api/v1${path}`, {
    cache: "no-store",
    ...init,
  });
  const payload = (await response.json()) as {
    success: boolean;
    data: T;
    error?: { message: string };
  };
  if (!response.ok || !payload.success)
    throw new Error(payload.error?.message ?? "Request failed");
  return payload.data;
}
async function change(path: string, method: string, body: object) {
  const { csrfToken } = await api<{ csrfToken: string }>("/auth/csrf");
  return api(path, {
    method,
    headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
    body: JSON.stringify(body),
  });
}

export function PulseView() {
  const { t, i18n } = useTranslation();
  const [pulse, setPulse] = useState<PulseData | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    void api<PulseData>(
      `/pulse/today?locale=${i18n.language.startsWith("am") ? "am" : "en"}`,
    )
      .then(setPulse)
      .catch((e: Error) => setError(e.message));
  }, [i18n.language]);
  const sections: [
    keyof Pick<
      PulseData,
      "moods" | "tracks" | "artists" | "genres" | "countries"
    >,
    string,
  ][] = [
    ["moods", t("pulseMoods")],
    ["tracks", t("pulseTracks")],
    ["artists", t("pulseArtists")],
    ["genres", t("pulseGenres")],
    ["countries", t("pulseCountries")],
  ];
  return (
    <section className="section-page" aria-labelledby="pulse-title">
      <p className="eyebrow">{t("pulseEyebrow")}</p>
      <h1 id="pulse-title">{t("pulse")}</h1>
      <p className="section-intro">{t("pulseExplanation")}</p>
      {error && <p role="alert">{error}</p>}
      {!pulse && !error && <p role="status">{t("loading")}</p>}
      {pulse && (
        <>
          <p>
            {t("pulseWindow", { date: pulse.date })} ·{" "}
            {t("pulseMinimum", { count: pulse.minimumContributors })}
          </p>
          {pulse.total === null ? (
            <p>{t("pulseSuppressed")}</p>
          ) : (
            <p>{t("pulseContributors", { count: pulse.total })}</p>
          )}
          {sections.map(([key, title]) => (
            <section key={key} aria-labelledby={`pulse-${key}`}>
              <h2 id={`pulse-${key}`}>{title}</h2>
              {pulse[key].length ? (
                <table>
                  <thead>
                    <tr>
                      <th scope="col">{t("pulseItem")}</th>
                      <th scope="col">{t("pulsePeople")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pulse[key].map((row) => (
                      <tr key={row.key}>
                        <th scope="row">{row.label}</th>
                        <td>{row.contributors}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <p>{t("pulseSuppressed")}</p>
              )}
            </section>
          ))}
        </>
      )}
    </section>
  );
}

export function AdminView() {
  const { t } = useTranslation();
  const [role, setRole] = useState("");
  const [reports, setReports] = useState<Report[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [resolutionReason, setResolutionReason] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [analytics, setAnalytics] = useState<Record<string, unknown> | null>(
    null,
  );
  const [trackId, setTrackId] = useState("");
  const [trackTitle, setTrackTitle] = useState("");
  const [mergeTarget, setMergeTarget] = useState("");
  const [trackStatus, setTrackStatus] = useState<
    "active" | "review" | "removed"
  >("review");
  const [reviewTracks, setReviewTracks] = useState<
    { id: string; title: string }[]
  >([]);
  const [taxonomyKind, setTaxonomyKind] = useState<"moods" | "genres">("moods");
  const [taxonomyId, setTaxonomyId] = useState("");
  const [english, setEnglish] = useState("");
  const [amharic, setAmharic] = useState("");
  const [userId, setUserId] = useState("");
  const [restrictedUntil, setRestrictedUntil] = useState("");
  useEffect(() => {
    void api<{ user: { role: string } }>("/me")
      .then(({ user }) => {
        setRole(user.role);
        if (user.role === "admin")
          void api<Record<string, unknown>>("/admin/analytics")
            .then(setAnalytics)
            .catch(() => {});
      })
      .catch(() => setRole("visitor"));
  }, []);
  async function load(more = false) {
    try {
      const page = await api<{ items: Report[]; nextCursor: string | null }>(
        `/admin/reports?reason=${encodeURIComponent(reason)}${more && nextCursor ? `&cursor=${encodeURIComponent(nextCursor)}` : ""}`,
      );
      setReports((current) =>
        more ? [...current, ...page.items] : page.items,
      );
      setNextCursor(page.nextCursor);
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function resolve(report: Report, action: "dismiss" | "remove") {
    try {
      await change(
        `/admin/reports/${report.id}/resolve?type=${report.type}`,
        "POST",
        { action, reason: resolutionReason },
      );
      setNotice(t("adminResolved"));
      setReports((rows) => rows.filter((r) => r.id !== report.id));
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function apply(path: string, method: string, body: object) {
    try {
      await change(path, method, body);
      setNotice(t("adminSaved"));
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <section className="section-page" aria-labelledby="admin-title">
      <h1 id="admin-title">{t("admin")}</h1>
      {role === "visitor" ||
      (role && !["moderator", "admin"].includes(role)) ? (
        <p>{t("adminDenied")}</p>
      ) : (
        <>
          <p>{t("adminQueueDescription")}</p>
          <label>
            {t("adminAccessReason")}
            <input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={300}
            />
          </label>
          <button type="button" onClick={() => void load(false)}>
            {t("adminOpenQueue")}
          </button>
          <label>
            {t("adminDecisionReason")}
            <input
              value={resolutionReason}
              onChange={(e) => setResolutionReason(e.target.value)}
              maxLength={300}
            />
          </label>
          {error && <p role="alert">{error}</p>}
          {notice && <p role="status">{notice}</p>}
          <table>
            <thead>
              <tr>
                <th scope="col">{t("adminReport")}</th>
                <th scope="col">{t("adminActions")}</th>
              </tr>
            </thead>
            <tbody>
              {reports.map((report) => (
                <tr key={report.id}>
                  <td>
                    <strong>
                      {report.type} · {report.reason}
                    </strong>
                    <br />
                    {report.trackTitle}
                    <br />
                    {report.content}
                  </td>
                  <td>
                    <button
                      type="button"
                      onClick={() => void resolve(report, "dismiss")}
                    >
                      {t("adminDismiss")}
                    </button>
                    <button
                      type="button"
                      onClick={() => void resolve(report, "remove")}
                    >
                      {t("adminRemove")}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {nextCursor && (
            <button type="button" onClick={() => void load(true)}>
              {t("more")}
            </button>
          )}
          {role === "admin" && analytics && (
            <section>
              <h2>{t("adminUsage")}</h2>
              <p>{t("adminUsageSource")}</p>
              <dl>
                <dt>{t("adminAccounts")}</dt>
                <dd>
                  {String(
                    (analytics.accounts as { count: number })?.count ?? "",
                  )}
                </dd>
                <dt>{t("adminWrites")}</dt>
                <dd>
                  {String(
                    (analytics.frequencyWrites as { count: number })?.count ??
                      "",
                  )}
                </dd>
                <dt>{t("adminProvider")}</dt>
                <dd>{String(analytics.providerRequests)}</dd>
              </dl>
            </section>
          )}
          {role === "admin" && (
            <>
              <section>
                <h2>{t("adminCatalog")}</h2>
                <button
                  type="button"
                  onClick={() =>
                    void api<{ items: { id: string; title: string }[] }>(
                      "/admin/tracks/review",
                    )
                      .then((p) => setReviewTracks(p.items))
                      .catch((e: Error) => setError(e.message))
                  }
                >
                  {t("adminReviewTracks")}
                </button>
                <ul>
                  {reviewTracks.map((row) => (
                    <li key={row.id}>
                      <button
                        type="button"
                        onClick={() => {
                          setTrackId(row.id);
                          setTrackTitle(row.title);
                        }}
                      >
                        {row.title}
                      </button>
                    </li>
                  ))}
                </ul>
                <label>
                  {t("adminTrackId")}
                  <input
                    value={trackId}
                    onChange={(e) => setTrackId(e.target.value)}
                  />
                </label>
                <label>
                  {t("adminTrackTitle")}
                  <input
                    value={trackTitle}
                    onChange={(e) => setTrackTitle(e.target.value)}
                  />
                </label>
                <label>
                  {t("adminTrackStatus")}
                  <ChoiceSelect
                    label={t("adminTrackStatus")}
                    value={trackStatus}
                    onValueChange={(value) =>
                      setTrackStatus(value as typeof trackStatus)
                    }
                    options={[
                      { value: "review", label: "review" },
                      { value: "active", label: "active" },
                      { value: "removed", label: "removed" },
                    ]}
                  />
                </label>
                <button
                  type="button"
                  onClick={() =>
                    void apply(`/admin/tracks/${trackId}`, "PATCH", {
                      ...(trackTitle ? { title: trackTitle } : {}),
                      status: trackStatus,
                      reason: resolutionReason,
                    })
                  }
                >
                  {t("adminSaveTrack")}
                </button>
                <label>
                  {t("adminMergeTarget")}
                  <input
                    value={mergeTarget}
                    onChange={(e) => setMergeTarget(e.target.value)}
                  />
                </label>
                <button
                  type="button"
                  onClick={() =>
                    void apply("/admin/tracks/merge", "POST", {
                      sourceId: trackId,
                      targetId: mergeTarget,
                      reason: resolutionReason,
                    })
                  }
                >
                  {t("adminMerge")}
                </button>
              </section>
              <section>
                <h2>{t("adminTranslations")}</h2>
                <label>
                  {t("adminCategory")}
                  <ChoiceSelect
                    label={t("adminCategory")}
                    value={taxonomyKind}
                    onValueChange={(value) =>
                      setTaxonomyKind(value as typeof taxonomyKind)
                    }
                    options={[
                      { value: "moods", label: t("pulseMoods") },
                      { value: "genres", label: t("pulseGenres") },
                    ]}
                  />
                </label>
                <label>
                  {t("adminTaxonomyId")}
                  <input
                    value={taxonomyId}
                    onChange={(e) => setTaxonomyId(e.target.value)}
                  />
                </label>
                <label>
                  English
                  <input
                    value={english}
                    onChange={(e) => setEnglish(e.target.value)}
                  />
                </label>
                <label>
                  አማርኛ
                  <input
                    value={amharic}
                    onChange={(e) => setAmharic(e.target.value)}
                  />
                </label>
                <button
                  type="button"
                  onClick={() =>
                    void apply(`/admin/${taxonomyKind}/${taxonomyId}`, "PUT", {
                      en: english,
                      am: amharic,
                      reason: resolutionReason,
                    })
                  }
                >
                  {t("adminSaveTranslations")}
                </button>
              </section>
              <section>
                <h2>{t("adminRestriction")}</h2>
                <label>
                  {t("adminUserId")}
                  <input
                    value={userId}
                    onChange={(e) => setUserId(e.target.value)}
                  />
                </label>
                <label>
                  {t("adminUntil")}
                  <input
                    type="datetime-local"
                    value={restrictedUntil}
                    onChange={(e) => setRestrictedUntil(e.target.value)}
                  />
                </label>
                <button
                  type="button"
                  onClick={() =>
                    void apply(`/admin/users/${userId}`, "PATCH", {
                      restrictedUntil: restrictedUntil
                        ? new Date(restrictedUntil).getTime()
                        : null,
                      reason: resolutionReason,
                    })
                  }
                >
                  {t("adminSaveRestriction")}
                </button>
              </section>
            </>
          )}
        </>
      )}
    </section>
  );
}
