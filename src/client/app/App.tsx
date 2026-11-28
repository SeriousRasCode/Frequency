import { useEffect, useState } from "react";
import { healthResponseSchema } from "../../shared/contracts/health";

type HealthState = "checking" | "ready" | "unavailable";

export function App() {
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

  return (
    <main className="page">
      <div className="wordmark" aria-label="Frequency">
        frequency<span aria-hidden="true">.</span>
      </div>
      <section className="hero" aria-labelledby="hero-title">
        <p className="eyebrow">A space for what music makes you feel</p>
        <h1 id="hero-title">
          Different lives.
          <br />
          <em>Same wavelength.</em>
        </h1>
        <p className="intro">
          A place for songs, feelings, and the moments they hold. We’re laying
          the foundation now.
        </p>
        <p className="status" role="status">
          <span className={`status-dot ${health}`} aria-hidden="true" />
          {health === "checking"
            ? "Connecting…"
            : health === "ready"
              ? "Connection ready"
              : "Connection unavailable"}
        </p>
      </section>
      <footer>Music has a way of finding us.</footer>
    </main>
  );
}
