import { readdir, readFile } from "node:fs/promises";
import { join, relative } from "node:path";

const root = join(process.cwd(), "dist");
async function files(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  return (
    await Promise.all(
      entries.map((entry) => {
        const path = join(directory, entry.name);
        return entry.isDirectory() ? files(path) : [path];
      }),
    )
  ).flat();
}

const paths = await files(root);
const names = paths.map((path) => relative(root, path).replaceAll("\\", "/"));
for (const forbidden of [
  "AGENTS.md",
  "docs/",
  "prompts/",
  ".dev.vars",
  ".env",
  "seeds/",
]) {
  if (names.some((name) => name === forbidden || name.startsWith(forbidden))) {
    throw new Error(`Private file in build: ${forbidden}`);
  }
}
const worker = await readFile(join(root, "sw.js"), "utf8");
if (worker.includes("__FREQUENCY_") || !worker.includes("/assets/")) {
  throw new Error("Service worker precache was not generated");
}
for (const path of paths.filter((name) => /\.(js|html|css)$/.test(name))) {
  const content = await readFile(path, "utf8");
  if (
    /GOOGLE_CLIENT_SECRET|RATE_LIMIT_SECRET|TURNSTILE_SECRET_KEY/.test(content)
  ) {
    throw new Error(
      `Server secret name in client artifact: ${relative(root, path)}`,
    );
  }
}
console.log(`Verified ${names.length} public build files`);
