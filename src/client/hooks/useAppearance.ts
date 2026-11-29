import { useEffect, useState } from "react";

type Theme = "dark" | "light" | "system";
function savedTheme(): Theme {
  try {
    const value = localStorage.getItem("frequency-theme");
    return value === "light" || value === "system" ? value : "dark";
  } catch {
    return "dark";
  }
}

export function useAppearance() {
  const [mode, setTheme] = useState<Theme>(savedTheme);
  const [systemDark, setSystemDark] = useState(
    () => window.matchMedia("(prefers-color-scheme: dark)").matches,
  );
  useEffect(() => {
    const sync = (event: Event) =>
      setTheme((event as CustomEvent<Theme>).detail);
    window.addEventListener("frequency-theme", sync);
    return () => window.removeEventListener("frequency-theme", sync);
  }, []);
  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const update = () => setSystemDark(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  const theme = mode === "system" ? (systemDark ? "dark" : "light") : mode;
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute("content", theme === "dark" ? "#0b0b10" : "#f4f2ee");
    try {
      localStorage.setItem("frequency-theme", mode);
    } catch {
      /* browser storage may be unavailable */
    }
  }, [theme, mode]);
  return { theme, setTheme };
}
