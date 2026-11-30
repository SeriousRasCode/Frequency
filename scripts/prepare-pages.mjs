import { copyFile, readFile } from "node:fs/promises";
import { join } from "node:path";

const root = process.cwd();
const source = join(root, "dist-worker", "index.js");
const target = join(root, "dist", "_worker.js");
const code = await readFile(source, "utf8");
if (!code.includes("ASSETS.fetch")) {
  throw new Error("Worker bundle does not serve Pages static assets");
}
await copyFile(source, target);
console.log("Prepared Pages Function at dist/_worker.js");
