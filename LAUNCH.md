# Frequency launch runbook

Remote deployment was approved after Phase 11. The D1 database was created on the confirmed Free account and its ID is tracked in `wrangler.jsonc` and `deploy/pages/wrangler.jsonc`. The live pilot is `https://frequency-1l5.pages.dev`. Google OAuth is not configured, so registered-only features remain unavailable.

## Local release gate

Use Node 22+ and pnpm 10.28.1. Run `pnpm install --frozen-lockfile`, `pnpm exec wrangler d1 migrations apply frequency-db --local`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm verify:artifact`, and `pnpm test:e2e`. The build is a deploy dry run. Check the migration output and confirm every test has actually run. CI performs these checks on a local D1 and mocked or disabled music providers; it never deploys.

The PWA caches only the generic `/` shell, manifest, icon and versioned build assets. API requests always go to the network. An unfinished frequency draft stays in browser local storage, is cleared on successful publication, sign out or account deletion, and is never sent automatically when connectivity returns. Shared-device users should sign out and clear browser storage. The service worker updates its cache with the next build and removes old Frequency static caches.

## Security and privacy review

- Server ownership checks cover diary, collections, export, deletion, publication and letters. Public anonymous DTOs omit author identifiers. Public discovery applies expiry, removal and blocks at read time.
- Cookies are HttpOnly, SameSite=Lax, Secure on HTTPS; mutation routes require Origin and CSRF. OAuth uses state, PKCE and nonce with verified ID tokens. Session and bearer tokens are stored as hashes. Static and API responses set restrictive security headers; token previews remain generic.
- Account export reads all owned rows in bounded pages. Deletion removes owned content, sessions and identity rate buckets, clears local drafts, and anonymizes retained audit actor/user targets. Restricted accounts can still export, sign out and delete. Pulse recomputes from current eligible rows.
- Database and Worker errors return generic 503 responses. D1 Free now enforces daily row limits; a quota failure must leave private content inaccessible and must never trigger a paid upgrade.
- Manual catalog links allow approved HTTPS hosts only; providers remain disabled. No remote art, audio hosting, tracking pixels or runtime AI are configured.

## Approval and configuration before a public pilot

1. Review and approve the English and Amharic draft text at `/privacy` and `/terms`, including the supplied operator contact, final retention and backup policy. Both pages identify themselves as pilot drafts; do not invite public users until this review is complete.
2. Approve an abuse plan for guest creation and suspicious writes. Current identity and privacy-preserving network rate buckets work locally, but Turnstile is not provisioned or integrated. Confirm whether the pilot can run with these controls or requires a challenge before launch.
3. Review Google OAuth consent screen and callback on `https://frequency-1l5.pages.dev/api/v1/auth/google/callback`, provider licensing/terms, account ownership and admin bootstrap. A live OAuth redirect and remote moderation access have not been exercised.
4. Check the actual Cloudflare and GitHub account plans and shared quota usage. As of 2026-11-29, official docs list Workers Free at 100,000 requests/day, 10 ms CPU/request and 50 subrequests/request; D1 Free at 5 million rows read/day, 100,000 rows written/day, 500 MB/database and 5 GB/account. D1 Free rejects further queries after daily row limits. Public-repository GitHub Actions on standard runners are free; private repositories consume account allowance. See [Workers limits](https://developers.cloudflare.com/workers/platform/limits/), [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/), [D1 limits](https://developers.cloudflare.com/d1/platform/limits/) and [GitHub Actions billing](https://docs.github.com/en/actions/concepts/billing-and-usage).

## Remote steps after explicit approval

Use a Cloudflare Free account with no automatic paid upgrade. The D1 IDs in both Wrangler files must match the intended account. The Pages project has a generated `RATE_LIMIT_SECRET`; never put secrets in `VITE_*`, git, CI logs or the client bundle. Google OAuth requires a future approved web client ID and `GOOGLE_CLIENT_SECRET`; until then it stays unavailable. Configure Turnstile only if its approved policy and code are ready. Review every SQL migration, take a protected D1 export or Time Travel checkpoint when the database has user data, run `wrangler d1 migrations apply frequency-db --remote`, then `pnpm build:pages`. From `deploy/pages`, deploy with `wrangler pages deploy ../../dist --project-name frequency --branch main`. Review the resulting `pages.dev` URL before any invitation.

Smoke test on the approved hostname: `/` and manifest over HTTPS; unknown `/api/v1/*` returns JSON 404; guest cookie/CSRF; manual song; anonymous publish and exact 24-hour expiry; private diary/collection isolation; no-login letter and revocation; export and deletion; Pulse suppression; staff-only admin queue; offline draft and no private response in Cache Storage; English/Amharic at 320, 390, 768 and 1440 px; keyboard focus and reduced motion. Test Google callback with real approved credentials. Inspect response headers, D1 row metrics, Worker CPU and request counts. If a smoke check fails, stop invitations and roll back the Worker version; restore database state only under a separately reviewed recovery plan.
