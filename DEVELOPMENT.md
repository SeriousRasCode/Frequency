# Local development

Use Node 22 or newer and pnpm 10.28.1. Install with `pnpm install --frozen-lockfile`.

`pnpm dev` builds the static shell, starts a local Wrangler Worker on port 8787, and starts Vite on port 5173. Open http://127.0.0.1:5173 for frontend hot reload. Vite proxies `/api` to Wrangler, so the browser uses same-origin requests. The Worker also serves the built shell at http://127.0.0.1:8787.

The `DB` binding in `wrangler.jsonc` names the approved remote database. Wrangler keeps `--local` D1 data separately in ignored `.wrangler` state. Run `pnpm exec wrangler d1 migrations apply frequency-db --local` before using the app or E2E tests. Use `--remote` only for an approved deployment.

Guest accounts work locally without secrets. Google sign in requires a Google web OAuth client with `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in an ignored `.dev.vars`; the authorized redirect URI for local Worker use is `http://127.0.0.1:8787/api/v1/auth/google/callback`. Set a long random `RATE_LIMIT_SECRET` before remote use. See `.dev.vars.example` for names. No remote resources are provisioned by these local steps.

Run `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, and `pnpm test:e2e` before opening a pull request. On local Windows, Playwright uses installed Edge; CI installs Chromium. The build command performs a Wrangler dry run and does not deploy.
