# Frequency

**Different lives. Same wavelength.**

Frequency is a place to express what music means to you, discover songs through shared feelings, and keep private memories connected to music. It is being built as a guest-first, English and Amharic web app. Frequency is not an audio streaming service, a dating app, or a popularity network.

## Current status

Phase 01 provides the application foundation: a React and Vite frontend, a same-origin Hono API on a Cloudflare Worker, a local D1 binding, a health endpoint, and automated checks. The product experiences described above are not implemented yet. No remote resources have been provisioned.

## Run locally

Install Node.js 22 or newer and pnpm 10.28.1, then run:

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Open `http://127.0.0.1:5173`. Vite proxies `/api` to the local Worker. The health endpoint is `http://127.0.0.1:5173/api/v1/health`. Local development needs no provider account, API key, or remote database.

## Checks

```sh
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm test:e2e
```

`pnpm build` includes a Worker dry run and does not deploy. See [local development notes](DEVELOPMENT.md) for the ports, local D1 placeholder, and browser test setup.
