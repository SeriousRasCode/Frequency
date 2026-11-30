# Frequency

**Different lives. Same wavelength.**

Frequency is a music-centered place to express a moment, discover songs through shared feelings, keep private memories, and send a song letter. It is guest-first and available in English and Amharic. Frequency does not stream audio, offer dating, or rank people by popularity.

The pilot runs at [frequency-1l5.pages.dev](https://frequency-1l5.pages.dev). The pilot privacy and terms drafts still need review before inviting public users.

## What works

- Daily Frequency: choose a catalog song, add moods and a thought, and publish anonymously or keep it private. Public discovery expires after 24 hours.
- Wavelength and Explore: discover eligible shared moments and catalog music, save songs, resonate, report, or block.
- Sound Diary and Collections: keep private history, notes, calendar views, and song collections.
- Unspoken: create a song letter and share its private link yourself. Recipients do not need an account.
- Pulse: view real aggregates with small-cohort suppression. Admin Studio provides role-checked moderation and catalog controls.
- Frequency Match: two registered participants answer 12 versioned questions. Results appear only after both consent, and either person can withdraw result sharing. Scores compare answers for entertainment only.
- Installable PWA: an offline shell and browser-local draft; private API responses are not cached.

Guest sessions and the local music catalog work without external credentials. Google sign-in is needed for registered-only features such as creating letters and Frequency Match. Google OAuth is available only when the server has a configured client.

Song search currently searches the local catalog. If a song is missing, a visitor can add its title and artist without signing in first; Frequency creates a guest session for that action. The empty state offers an optional MusicBrainz website search that opens only when clicked. Automated external provider lookup is not enabled.

To enable Google sign-in, follow the [OAuth setup steps](DEVELOPMENT.md). Local server credentials go in the ignored `.dev.vars` file; production credentials go in Cloudflare Pages secrets. Never paste the client secret into a public issue, chat, or committed file.

## Run locally

Install Node.js 22 or newer and pnpm 10.28.1. Then run:

```sh
pnpm install --frozen-lockfile
pnpm exec wrangler d1 migrations apply frequency-db --local
pnpm dev
```

Open `http://127.0.0.1:5173`. Vite proxies `/api` to the local Worker. Local development needs no music provider account, hosted audio, or remote database. See [DEVELOPMENT.md](DEVELOPMENT.md) for configuration and ports.

## Verify and deploy

```sh
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm verify:artifact
pnpm test:e2e
```

`pnpm build` performs a Wrangler dry run; it does not deploy. The [launch runbook](LAUNCH.md) covers remote D1 migrations, secrets, smoke checks, and rollback. `wrangler.jsonc` contains the approved remote D1 ID; `--local` commands still use isolated local database state.

`pnpm build:pages` builds and verifies the Pages package in `dist/`. Pages configuration is in `deploy/pages/wrangler.jsonc`; it uses the same D1 database and same-origin API as the Worker build.

Frequency is designed for a $0 initial infrastructure budget. Music metadata is local-first and provider-independent; no paid API, runtime AI, audio hosting, or tracking pixel is required.
