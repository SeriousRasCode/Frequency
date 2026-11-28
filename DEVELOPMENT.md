# Local development

Use Node 22 or newer and pnpm 10.28.1. Install with `pnpm install --frozen-lockfile`.

`pnpm dev` builds the static shell, starts a local Wrangler Worker on port 8787, and starts Vite on port 5173. Open http://127.0.0.1:5173 for frontend hot reload. Vite proxies `/api` to Wrangler, so the browser uses same-origin requests. The Worker also serves the built shell at http://127.0.0.1:8787.

The `DB` binding in `wrangler.jsonc` uses a local placeholder ID. Wrangler keeps local D1 data in ignored `.wrangler` state. There are no tables or seed migrations in Phase 01; the schema and catalog are Phase 03 work. Never deploy with the placeholder database ID. No login, provider, or remote Cloudflare setup is needed for Phase 01.

Run `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, and `pnpm test:e2e` before opening a pull request. On local Windows, Playwright uses installed Edge; CI installs Chromium. The build command performs a Wrangler dry run and does not deploy.
