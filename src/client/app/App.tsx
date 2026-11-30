import { lazy, Suspense, useEffect, useState } from "react";
import {
  BrowserRouter,
  Link,
  NavLink,
  Route,
  Routes,
  useLocation,
} from "react-router-dom";
import { useTranslation } from "react-i18next";
import { healthResponseSchema } from "../../shared/contracts/health";
import { EmptyState, OfflineBanner } from "../components/States";
import { ChoiceSelect } from "../components/ChoiceSelect";
import { Wavelength, CatalogDetail } from "../components/Wavelength";
import { saveAccountPreference } from "../lib/preferences";
import { useAppearance } from "../hooks/useAppearance";
import "../locales/i18n";

const CatalogSearch = lazy(() =>
  import("../components/CatalogSearch").then((module) => ({
    default: module.CatalogSearch,
  })),
);
const AccountPage = lazy(() =>
  import("../components/AccountPage").then((module) => ({
    default: module.AccountPage,
  })),
);
const DailyFrequency = lazy(() =>
  import("../components/DailyFrequency").then((module) => ({
    default: module.DailyFrequency,
  })),
);
const Diary = lazy(() =>
  import("../components/DiaryCollections").then((module) => ({
    default: module.Diary,
  })),
);
const Collections = lazy(() =>
  import("../components/DiaryCollections").then((module) => ({
    default: module.Collections,
  })),
);
const Unspoken = lazy(() =>
  import("../components/Unspoken").then((module) => ({
    default: module.Unspoken,
  })),
);
const LetterReceiver = lazy(() =>
  import("../components/Unspoken").then((module) => ({
    default: module.LetterReceiver,
  })),
);
const PulseView = lazy(() =>
  import("../components/PulseAdmin").then((module) => ({
    default: module.PulseView,
  })),
);
const AdminView = lazy(() =>
  import("../components/PulseAdmin").then((module) => ({
    default: module.AdminView,
  })),
);
const PolicyPage = lazy(() =>
  import("../components/Policies").then((module) => ({
    default: module.PolicyPage,
  })),
);
const MatchHome = lazy(() =>
  import("../components/FrequencyMatch").then((module) => ({
    default: module.MatchHome,
  })),
);
const MatchChallenge = lazy(() =>
  import("../components/FrequencyMatch").then((module) => ({
    default: module.MatchChallenge,
  })),
);

type HealthState = "checking" | "ready" | "unavailable";
const mainNavigation = [
  ["/wavelength", "wavelength"],
  ["/explore", "explore"],
  ["/pulse", "pulse"],
  ["/diary", "diary"],
  ["/unspoken", "unspoken"],
  ["/collections", "collections"],
  ["/match", "match"],
] as const;
const mobileNavigation = [
  ["/wavelength", "wavelength"],
  ["/explore", "explore"],
  ["/create", "create"],
  ["/diary", "diary"],
  ["/more", "menu"],
] as const;

function MobileIcon({ name }: { name: string }) {
  const paths: Record<string, React.ReactNode> = {
    wavelength: <path d="M2 12h3l2-5 4 10 2-5h3l2-3 2 3h2" />,
    explore: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="m15 9-2 4-4 2 2-4 4-2Z" />
      </>
    ),
    create: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 8v8M8 12h8" />
      </>
    ),
    diary: (
      <>
        <path d="M5 3h12a2 2 0 0 1 2 2v16H7a2 2 0 0 1-2-2V3Z" />
        <path d="M5 17h14M9 8h6" />
      </>
    ),
    you: (
      <>
        <circle cx="12" cy="8" r="3" />
        <path d="M5 20a7 7 0 0 1 14 0" />
      </>
    ),
    menu: (
      <>
        <path d="M4 7h16M4 12h16M4 17h16" />
      </>
    ),
  };
  return (
    <svg
      viewBox="0 0 24 24"
      width="22"
      height="22"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name]}
    </svg>
  );
}

function NavItem({
  to,
  label,
  icon,
}: {
  to: string;
  label: string;
  icon?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <NavLink
      to={to}
      className={({ isActive }) => (isActive ? "nav-link active" : "nav-link")}
    >
      {icon && <MobileIcon name={label} />}
      {t(label)}
    </NavLink>
  );
}

function AppShell() {
  const { t, i18n } = useTranslation();
  const { theme, setTheme } = useAppearance();
  const location = useLocation();
  const [health, setHealth] = useState<HealthState>("checking");
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/v1/health", { signal: controller.signal, cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error("Health request failed");
        healthResponseSchema.parse(await response.json());
        setHealth("ready");
      })
      .catch(() => {
        if (!controller.signal.aborted) setHealth("unavailable");
      });
    return () => controller.abort();
  }, []);
  useEffect(() => {
    document.title = `${t("appName")} · ${t("tagline")}`;
  }, [i18n.language, t]);
  useEffect(() => {
    const privatePath =
      /^(\/diary|\/collections|\/profile|\/settings|\/create|\/unspoken|\/letter|\/match|\/admin)(\/|$)/.test(
        location.pathname,
      );
    let robots = document.querySelector<HTMLMetaElement>('meta[name="robots"]');
    if (!robots) {
      robots = document.createElement("meta");
      robots.name = "robots";
      document.head.append(robots);
    }
    robots.content = privatePath ? "noindex,nofollow" : "index,follow";
  }, [location.pathname]);
  const section = location.pathname.split("/")[1] || "home";
  const innerParent: readonly [string, string] | null =
    location.pathname.startsWith("/track/") ||
    location.pathname.startsWith("/artist/")
      ? ["/explore", "explore"]
      : location.pathname.startsWith("/diary/")
        ? ["/diary", "diary"]
        : location.pathname.startsWith("/letter/")
          ? ["/unspoken", "unspoken"]
          : location.pathname.startsWith("/match/")
            ? ["/match", "match"]
            : location.pathname === "/settings"
              ? ["/profile", "you"]
              : null;
  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">
        {t("skip")}
      </a>
      <OfflineBanner />
      <aside className="sidebar" aria-label={t("primaryNavigation")}>
        <Link className="wordmark" to="/" aria-label={t("appName")}>
          frequency<span aria-hidden="true">.</span>
        </Link>
        <nav className="desktop-nav" aria-label={t("primaryNavigation")}>
          {mainNavigation.map(([to, label]) => (
            <NavItem key={to} to={to} label={label} />
          ))}
          <NavItem to="/create" label="create" />
        </nav>
        <div className="sidebar-end">
          <NavItem to="/profile" label="you" />
          <NavItem to="/settings" label="settings" />
        </div>
      </aside>
      <div className="content-shell">
        <header className="topbar">
          {innerParent ? (
            <Link className="mobile-back" to={innerParent[0]}>
              <span aria-hidden="true">←</span> {t(innerParent[1])}
            </Link>
          ) : (
            <Link
              className="wordmark mobile-wordmark"
              to="/"
              aria-label={t("appName")}
            >
              frequency<span aria-hidden="true">.</span>
            </Link>
          )}
          <span className="section-name">
            {t(section, { defaultValue: t("appName") })}
          </span>
          <div className="preferences">
            <label className="visually-hidden" htmlFor="locale-select">
              {t("language")}
            </label>
            <ChoiceSelect
              id="locale-select"
              label={t("language")}
              value={i18n.language.startsWith("am") ? "am" : "en"}
              onValueChange={(value) => {
                void i18n.changeLanguage(value);
                void saveAccountPreference({
                  locale: value as "en" | "am",
                });
              }}
              options={[
                { value: "en", label: "English" },
                { value: "am", label: "አማርኛ" },
              ]}
            />
            <button
              type="button"
              className="utility-button"
              onClick={() => {
                const next = theme === "dark" ? "light" : "dark";
                setTheme(next);
                void saveAccountPreference({ theme: next });
              }}
              aria-label={t(theme === "dark" ? "lightMode" : "darkMode")}
            >
              {theme === "dark" ? "☀" : "☾"}
            </button>
          </div>
        </header>
        <main id="main-content" tabIndex={-1}>
          <Suspense fallback={<p role="status">{t("loading")}</p>}>
            <Routes>
              <Route path="/" element={<Home health={health} />} />
              <Route path="/wavelength" element={<Wavelength />} />
              <Route path="/create" element={<DailyFrequency />} />
              <Route path="/explore" element={<CatalogSearch />} />
              <Route path="/pulse" element={<PulseView />} />
              <Route path="/diary" element={<Diary />} />
              <Route path="/diary/calendar" element={<Diary calendar />} />
              <Route path="/unspoken" element={<Unspoken />} />
              <Route path="/letter/:token" element={<LetterReceiver />} />
              <Route path="/match" element={<MatchHome />} />
              <Route path="/match/:token" element={<MatchChallenge />} />
              <Route path="/collections" element={<Collections />} />
              <Route
                path="/track/:id"
                element={<CatalogDetail kind="track" />}
              />
              <Route
                path="/artist/:id"
                element={<CatalogDetail kind="artist" />}
              />
              <Route path="/profile" element={<AccountPage />} />
              <Route path="/more" element={<MorePage />} />
              <Route path="/settings" element={<AccountPage settings />} />
              <Route path="/admin" element={<AdminView />} />
              <Route path="/privacy" element={<PolicyPage kind="privacy" />} />
              <Route path="/terms" element={<PolicyPage kind="terms" />} />
              <Route
                path="*"
                element={
                  <SectionPage
                    title="notFound"
                    description="notFoundDescription"
                  />
                }
              />
            </Routes>
          </Suspense>
        </main>
        <footer className="footer">
          <span>{t("footer")}</span>
          <div>
            <Link to="/match">{t("match")}</Link>
            <Link to="/privacy">{t("privacy")}</Link>
            <Link to="/terms">{t("terms")}</Link>
          </div>
        </footer>
      </div>
      <nav className="mobile-nav" aria-label={t("mobileNavigation")}>
        {mobileNavigation.map(([to, label]) => (
          <NavItem key={to} to={to} label={label} icon />
        ))}
      </nav>
    </div>
  );
}

function Home({ health }: { health: HealthState }) {
  const { t } = useTranslation();
  return (
    <div className="home">
      <section className="hero" aria-labelledby="hero-title">
        <p className="eyebrow">{t("eyebrow")}</p>
        <h1 id="hero-title">
          {t("heroFirst")}
          <br />
          <em>{t("heroSecond")}</em>
        </h1>
        <p className="intro">{t("intro")}</p>
        <Link className="primary-action" to="/create">
          {t("startExpression")} <span aria-hidden="true">↗</span>
        </Link>
        <p className="status" role="status">
          <span className={`status-dot ${health}`} aria-hidden="true" />
          {t(
            health === "checking"
              ? "connecting"
              : health === "ready"
                ? "connectionReady"
                : "connectionUnavailable",
          )}
        </p>
      </section>
      <section className="home-discovery" aria-labelledby="discover-title">
        <div>
          <p className="eyebrow">{t("discoverEyebrow")}</p>
          <h2 id="discover-title">{t("wavelength")}</h2>
        </div>
        <Wavelength compact />
      </section>
    </div>
  );
}

function MorePage() {
  const { t } = useTranslation();
  const destinations = [
    ["/profile", "you"],
    ["/pulse", "pulse"],
    ["/unspoken", "unspoken"],
    ["/collections", "collections"],
    ["/match", "match"],
    ["/settings", "settings"],
  ] as const;
  return (
    <section className="section-page more-page">
      <p className="eyebrow">{t("appName")}</p>
      <h1>{t("menu")}</h1>
      <nav aria-label={t("menu")} className="more-links">
        {destinations.map(([to, label]) => (
          <Link key={to} to={to}>
            {t(label)} <span aria-hidden="true">↗</span>
          </Link>
        ))}
      </nav>
    </section>
  );
}

function SectionPage({
  title,
  description,
  links = [],
}: {
  title: string;
  description: string;
  links?: readonly (readonly [string, string])[];
}) {
  const { t } = useTranslation();
  return (
    <section className="section-page" aria-labelledby="section-title">
      <p className="eyebrow">{t("appName")}</p>
      <h1 id="section-title">{t(title)}</h1>
      <p className="section-intro">{t(description)}</p>
      <EmptyState title={t("nothingHereYet")} description={t("phaseNotice")} />
      {links.length > 0 && (
        <div className="related-links">
          {links.map(([href, label]) => (
            <Link key={href} to={href}>
              {t(label)} <span aria-hidden="true">↗</span>
            </Link>
          ))}
        </div>
      )}
    </section>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <AppShell />
    </BrowserRouter>
  );
}
