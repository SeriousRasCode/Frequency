import { useEffect, useState } from "react";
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
import { useAppearance } from "../hooks/useAppearance";
import "../locales/i18n";

type HealthState = "checking" | "ready" | "unavailable";
const mainNavigation = [
  ["/wavelength", "wavelength"],
  ["/explore", "explore"],
  ["/pulse", "pulse"],
  ["/diary", "diary"],
  ["/unspoken", "unspoken"],
  ["/collections", "collections"],
] as const;
const mobileNavigation = [
  ["/wavelength", "wavelength"],
  ["/explore", "explore"],
  ["/create", "create"],
  ["/diary", "diary"],
  ["/profile", "you"],
] as const;

function NavItem({ to, label }: { to: string; label: string }) {
  const { t } = useTranslation();
  return (
    <NavLink
      to={to}
      className={({ isActive }) => (isActive ? "nav-link active" : "nav-link")}
    >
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
          <Link
            className="wordmark mobile-wordmark"
            to="/"
            aria-label={t("appName")}
          >
            frequency<span aria-hidden="true">.</span>
          </Link>
          <span className="section-name">
            {t(section, { defaultValue: t("appName") })}
          </span>
          <div className="preferences">
            <label className="visually-hidden" htmlFor="locale-select">
              {t("language")}
            </label>
            <select
              id="locale-select"
              value={i18n.language.startsWith("am") ? "am" : "en"}
              onChange={(event) => {
                void i18n.changeLanguage(event.target.value);
              }}
            >
              <option value="en">English</option>
              <option value="am">አማርኛ</option>
            </select>
            <button
              type="button"
              className="utility-button"
              onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
              aria-label={t(theme === "dark" ? "lightMode" : "darkMode")}
            >
              {theme === "dark" ? "☀" : "☾"}
            </button>
          </div>
        </header>
        <main id="main-content" tabIndex={-1}>
          <Routes>
            <Route path="/" element={<Home health={health} />} />
            <Route
              path="/wavelength"
              element={
                <SectionPage
                  title="wavelength"
                  description="wavelengthDescription"
                />
              }
            />
            <Route
              path="/create"
              element={
                <SectionPage title="create" description="createDescription" />
              }
            />
            <Route
              path="/explore"
              element={
                <SectionPage
                  title="explore"
                  description="exploreDescription"
                  links={[
                    ["/pulse", "pulse"],
                    ["/unspoken", "unspoken"],
                  ]}
                />
              }
            />
            <Route
              path="/pulse"
              element={
                <SectionPage title="pulse" description="pulseDescription" />
              }
            />
            <Route
              path="/diary"
              element={
                <SectionPage
                  title="diary"
                  description="diaryDescription"
                  links={[["/diary/calendar", "calendar"]]}
                />
              }
            />
            <Route
              path="/diary/calendar"
              element={
                <SectionPage title="calendar" description="diaryDescription" />
              }
            />
            <Route
              path="/unspoken"
              element={
                <SectionPage
                  title="unspoken"
                  description="unspokenDescription"
                />
              }
            />
            <Route
              path="/letter/:token"
              element={
                <SectionPage title="letter" description="letterUnavailable" />
              }
            />
            <Route
              path="/match"
              element={
                <SectionPage title="match" description="futureDescription" />
              }
            />
            <Route
              path="/match/:token"
              element={
                <SectionPage title="match" description="futureDescription" />
              }
            />
            <Route
              path="/collections"
              element={
                <SectionPage
                  title="collections"
                  description="collectionsDescription"
                />
              }
            />
            <Route
              path="/track/:id"
              element={
                <SectionPage title="track" description="trackUnavailable" />
              }
            />
            <Route
              path="/artist/:id"
              element={
                <SectionPage title="artist" description="artistUnavailable" />
              }
            />
            <Route
              path="/profile"
              element={
                <SectionPage
                  title="you"
                  description="profileDescription"
                  links={[
                    ["/settings", "settings"],
                    ["/collections", "collections"],
                  ]}
                />
              }
            />
            <Route
              path="/settings"
              element={
                <SectionPage
                  title="settings"
                  description="settingsDescription"
                />
              }
            />
            <Route
              path="/admin"
              element={
                <SectionPage title="admin" description="adminUnavailable" />
              }
            />
            <Route
              path="/privacy"
              element={
                <SectionPage title="privacy" description="policyUnavailable" />
              }
            />
            <Route
              path="/terms"
              element={
                <SectionPage title="terms" description="policyUnavailable" />
              }
            />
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
        </main>
        <footer className="footer">
          <span>{t("footer")}</span>
          <div>
            <Link to="/privacy">{t("privacy")}</Link>
            <Link to="/terms">{t("terms")}</Link>
          </div>
        </footer>
      </div>
      <nav className="mobile-nav" aria-label={t("mobileNavigation")}>
        {mobileNavigation.map(([to, label]) => (
          <NavItem key={to} to={to} label={label} />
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
        <EmptyState
          title={t("noFrequencies")}
          description={t("noFrequenciesDescription")}
          action={{ href: "/explore", label: t("explore") }}
        />
      </section>
    </div>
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
