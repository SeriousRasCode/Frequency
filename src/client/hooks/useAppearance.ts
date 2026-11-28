import { useEffect, useState } from "react";

type Theme = "dark" | "light";
function savedTheme(): Theme {
  try {
    return localStorage.getItem("frequency-theme") === "light"
      ? "light"
      : "dark";
  } catch {
    return "dark";
  }
}

export function useAppearance() {
  const [theme, setTheme] = useState<Theme>(savedTheme);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute("content", theme === "dark" ? "#0b0b10" : "#f4f2ee");
    try {
      localStorage.setItem("frequency-theme", theme);
    } catch {
      /* browser storage may be unavailable */
    }
  }, [theme]);
  return { theme, setTheme };
}
