import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { applyAccountTheme } from "../lib/preferences";
import { clearComposeDraft } from "../lib/draft";
import { confirmAction } from "../lib/confirm";
import { ChoiceSelect } from "./ChoiceSelect";

type User = {
  id: string;
  role: "guest" | "user" | "moderator" | "admin";
  displayName: string | null;
  username: string | null;
  email: string | null;
  countryCode: string | null;
  preferences: {
    locale: "en" | "am";
    theme: "dark" | "light" | "system";
    timezone: string;
    countryOptIn: boolean;
  };
};

async function csrfToken() {
  const response = await fetch("/api/v1/auth/csrf", { cache: "no-store" });
  if (!response.ok) throw new Error("Session expired");
  const payload: { data: { csrfToken: string } } = await response.json();
  return payload.data.csrfToken;
}
async function mutate(path: string, method: string, body?: unknown) {
  const response = await fetch(path, {
    method,
    headers: {
      "Content-Type": "application/json",
      "X-CSRF-Token": await csrfToken(),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
  });
  const payload: {
    success: boolean;
    data?: { user?: User };
    error?: { message: string };
  } = await response.json();
  if (!response.ok) throw new Error(payload.error?.message ?? "Request failed");
  return payload.data;
}

export function AccountPage({ settings = false }: { settings?: boolean }) {
  const { t, i18n } = useTranslation();
  const [user, setUser] = useState<User | null>(null);
  const [googleAvailable, setGoogleAvailable] = useState(false);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [countryCode, setCountryCode] = useState("");
  const [locale, setLocale] = useState<"en" | "am">("en");
  const [theme, setTheme] = useState<"dark" | "light" | "system">("dark");
  const [timezone, setTimezone] = useState("UTC");
  const [countryOptIn, setCountryOptIn] = useState(false);
  useEffect(() => {
    let active = true;
    fetch("/api/v1/auth/config", { cache: "no-store" })
      .then(
        async (response) =>
          response.json() as Promise<{ data: { googleAvailable: boolean } }>,
      )
      .then((payload) => {
        if (active) setGoogleAvailable(payload.data.googleAvailable);
      })
      .catch(() => {});
    fetch("/api/v1/me", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) return null;
        const payload: { data: { user: User } } = await response.json();
        return payload.data.user;
      })
      .then((value) => {
        if (!active) return;
        setUser(value);
        setLoading(false);
        if (value) {
          setDisplayName(value.displayName ?? "");
          setCountryCode(value.countryCode ?? "");
          setLocale(value.preferences.locale);
          setTheme(value.preferences.theme);
          setTimezone(value.preferences.timezone);
          setCountryOptIn(value.preferences.countryOptIn);
          void i18n.changeLanguage(value.preferences.locale);
          applyAccountTheme(value.preferences.theme);
        }
      })
      .catch(() => {
        if (active) {
          setLoading(false);
          setMessage(t("accountUnavailable"));
        }
      });
    return () => {
      active = false;
    };
  }, []);
  async function startGuest() {
    try {
      const response = await fetch("/api/v1/auth/guest", {
        method: "POST",
        headers: { Origin: location.origin },
        cache: "no-store",
      });
      const payload: { data?: { user: User }; error?: { message: string } } =
        await response.json();
      if (!response.ok || !payload.data?.user)
        throw new Error(payload.error?.message ?? "Request failed");
      setUser(payload.data.user);
      void i18n.changeLanguage(payload.data.user.preferences.locale);
      applyAccountTheme(payload.data.user.preferences.theme);
      setMessage(t("guestReady"));
    } catch (error) {
      setMessage(String(error));
    }
  }
  async function saveProfile(event: React.FormEvent) {
    event.preventDefault();
    try {
      const data = await mutate("/api/v1/me", "PATCH", {
        displayName: displayName.trim() || null,
        countryCode: countryCode.trim().toUpperCase() || null,
      });
      if (data?.user) setUser(data.user);
      setMessage(t("saved"));
    } catch (error) {
      setMessage(String(error));
    }
  }
  async function savePreferences(event: React.FormEvent) {
    event.preventDefault();
    try {
      const data = await mutate("/api/v1/me/preferences", "PATCH", {
        locale,
        theme,
        timezone,
        countryOptIn,
      });
      if (data?.user) setUser(data.user);
      void i18n.changeLanguage(locale);
      applyAccountTheme(theme);
      setMessage(t("saved"));
    } catch (error) {
      setMessage(String(error));
    }
  }
  async function logout() {
    try {
      await mutate("/api/v1/auth/logout", "POST");
      clearComposeDraft();
      setUser(null);
      setMessage(t("signedOut"));
    } catch (error) {
      setMessage(String(error));
    }
  }
  async function removeAccount() {
    if (!(await confirmAction(t("deleteConfirm"), t("confirm"), t("cancel"))))
      return;
    try {
      await mutate("/api/v1/me", "DELETE", { confirmation: "DELETE" });
      clearComposeDraft();
      setUser(null);
      setMessage(t("accountDeleted"));
    } catch (error) {
      setMessage(String(error));
    }
  }
  return (
    <section
      className="section-page account-page"
      aria-labelledby="account-title"
    >
      <p className="eyebrow">{t("appName")}</p>
      <h1 id="account-title">{t(settings ? "settings" : "you")}</h1>
      {loading && <p role="status">{t("loading")}</p>}
      {message && <p role="status">{message}</p>}
      {!loading && !user && (
        <div>
          <p>{t("guestInvitation")}</p>
          <button type="button" onClick={() => void startGuest()}>
            {t("continueGuest")}
          </button>
          <p>
            {googleAvailable ? (
              <a href="/api/v1/auth/google">{t("continueGoogle")}</a>
            ) : (
              <span>{t("googleUnavailable")}</span>
            )}
          </p>
        </div>
      )}
      {user && (
        <div className="account-stack">
          <p>{user.role === "guest" ? t("guestAccount") : user.email}</p>
          {(user.role === "moderator" || user.role === "admin") && (
            <p>
              <Link to="/admin">{t("admin")}</Link>
            </p>
          )}
          {user.role === "guest" && googleAvailable && (
            <p>
              <a href="/api/v1/auth/google">{t("upgradeGoogle")}</a>
            </p>
          )}
          <form onSubmit={(event) => void saveProfile(event)}>
            <label htmlFor="display-name">{t("displayName")}</label>
            <input
              id="display-name"
              maxLength={80}
              value={displayName}
              onChange={(event) => setDisplayName(event.target.value)}
            />
            <label htmlFor="country-code">{t("countryCode")}</label>
            <input
              id="country-code"
              maxLength={2}
              pattern="[A-Za-z]{2}"
              value={countryCode}
              onChange={(event) => setCountryCode(event.target.value)}
            />
            <button type="submit">{t("saveProfile")}</button>
          </form>
          <form onSubmit={(event) => void savePreferences(event)}>
            <label htmlFor="account-locale">{t("language")}</label>
            <ChoiceSelect
              id="account-locale"
              label={t("language")}
              value={locale}
              onValueChange={(value) => setLocale(value as "en" | "am")}
              options={[
                { value: "en", label: "English" },
                { value: "am", label: "አማርኛ" },
              ]}
            />
            <label htmlFor="account-theme">{t("appearance")}</label>
            <ChoiceSelect
              id="account-theme"
              label={t("appearance")}
              value={theme}
              onValueChange={(value) =>
                setTheme(value as "dark" | "light" | "system")
              }
              options={[
                { value: "dark", label: t("dark") },
                { value: "light", label: t("light") },
                { value: "system", label: t("system") },
              ]}
            />
            <label htmlFor="account-timezone">{t("timezone")}</label>
            <input
              id="account-timezone"
              maxLength={100}
              value={timezone}
              onChange={(event) => setTimezone(event.target.value)}
            />
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={countryOptIn}
                onChange={(event) => setCountryOptIn(event.target.checked)}
              />
              {t("countryOptIn")}
            </label>
            <button type="submit">{t("savePreferences")}</button>
          </form>
          <a href="/api/v1/me/export" download>
            {t("exportData")}
          </a>
          <button type="button" onClick={() => void logout()}>
            {t("signOut")}
          </button>
          <button type="button" onClick={() => void removeAccount()}>
            {t("deleteAccount")}
          </button>
        </div>
      )}
    </section>
  );
}
