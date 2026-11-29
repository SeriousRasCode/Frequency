export async function saveAccountPreference(value: {
  locale?: "en" | "am";
  theme?: "dark" | "light";
}) {
  try {
    const csrfResponse = await fetch("/api/v1/auth/csrf", {
      cache: "no-store",
    });
    if (!csrfResponse.ok) return;
    const csrf: { data: { csrfToken: string } } = await csrfResponse.json();
    await fetch("/api/v1/me/preferences", {
      method: "PATCH",
      cache: "no-store",
      headers: {
        "Content-Type": "application/json",
        "X-CSRF-Token": csrf.data.csrfToken,
      },
      body: JSON.stringify(value),
    });
  } catch {
    // Local appearance and language choices still work when offline.
  }
}

export function applyAccountTheme(theme: "dark" | "light" | "system") {
  window.dispatchEvent(new CustomEvent("frequency-theme", { detail: theme }));
}
