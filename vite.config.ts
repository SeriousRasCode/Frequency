import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { createHash } from "node:crypto";

async function staticFiles(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = await Promise.all(
    entries.map(async (entry) => {
      const path = join(directory, entry.name);
      return entry.isDirectory() ? staticFiles(path) : [path];
    }),
  );
  return files.flat();
}

export default defineConfig({
  plugins: [
    react(),
    {
      name: "frequency-static-precache",
      apply: "build",
      async closeBundle() {
        const root = join(process.cwd(), "dist");
        const assets = (await staticFiles(join(root, "assets")))
          .filter((path) => !path.endsWith(".woff"))
          .map((path) => `/${relative(root, path).replaceAll("\\", "/")}`);
        const precache = ["/", "/manifest.webmanifest", "/icon.svg", ...assets];
        const source = await readFile(join(root, "sw.js"), "utf8");
        await writeFile(
          join(root, "sw.js"),
          source
            .replace("__FREQUENCY_PRECACHE__", JSON.stringify(precache))
            .replace(
              "__FREQUENCY_VERSION__",
              createHash("sha256")
                .update(JSON.stringify(precache))
                .update(await readFile(join(root, "index.html")))
                .digest("hex")
                .slice(0, 16),
            ),
        );
      },
    },
  ],
  server: {
    proxy: { "/api": { target: "http://127.0.0.1:8787", changeOrigin: false } },
  },
});
