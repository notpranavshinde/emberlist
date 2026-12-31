# Emberlist web and API

Use Node.js 24, npm and PostgreSQL. Run these commands in `web/`. The browser bundle is built by Vite. Run the Vercel functions with the same origin as the browser to use authentication and the workspace API. `npm run dev` alone only runs Vite.

## Browser source layout

| Folder | Holds |
| --- | --- |
| `src/App.tsx`, `src/app/` | Startup gates, routes, the page frame and `useWorkspaceApp`, which connects the features to one synced workspace. |
| `src/features/` | One folder per feature, with its components, state and tests. Its `index.ts` lists what other folders may import. |
| `src/shared/` | Generic UI and hooks, plus the workspace data and current day contexts. |
| `src/lib/` | Workspace, sync, parsing and storage logic without React. |

Imports go down this list, never up. ESLint enforces that and rejects imports that skip a feature's index.

Views read data with `useWorkspacePayload` and make changes with `useTaskActions` or `useProjectActions`. Those actions save through `commit` in `src/features/activity`, which adds undo and the task timeline. Add a new edit there, not in a component.

## Configure the server

Start with [.env.example](.env.example). Keep these variables server-side. Never use a `VITE_` prefix.

| Setting | Value |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection string with TLS in production. A transaction pooler is fine. |
| `WORKSPACE_LISTEN_URL` | Optional direct connection to the same database for LISTEN. Omit for polling only. |
| `EMBERLIST_OWNER_ID` | The owner's Google OpenID Connect subject (`sub`), not an email. An existing signed-in browser session shows it as `session.accountId` at `/api/auth/session` before cutover. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google OAuth web client. Register `/api/auth/google/callback` on the exact app origin. |
| `GOOGLE_ANDROID_CLIENT_IDS` | Comma-separated Android OAuth client IDs registered to the package and signing certificates you trust. |
| `EMBERLIST_AUTH_SECRET` | At least 32 random bytes, unique to this environment. Rotation signs out web sessions. |
| `EMBERLIST_APP_ORIGIN` | Canonical origin, e.g. `https://emberlist.dev`. |

Optional analytics and rate limiting use `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` and `ANALYTICS_ID_SECRET`. The separate `/#/stats` dashboard requires `EMBERLIST_ADMIN_AUTH_SECRET`, `EMBERLIST_ANALYTICS_ADMIN_EMAILS` and its own registered callback at `/api/admin/auth/google/callback`. No workspace access is granted through admin login.

## Install and migrate

Set environment variables in the process running the scripts. Back up the database first. On databases with the old OAuth migration recorded, migration 003 permanently removes the retired integration's eight authorization and audit tables, including stored credentials. It leaves the workspace tables intact.

```sh
npm ci
npm run db:migrate
npm run build
```

Deploy the browser and API together. See [the workspace protocol](../docs/cloud.md) for the initial transfer and recovery procedure.

## Verify

```sh
npm audit --audit-level=high
npm run lint
npm test
npm run security:check
npm run build
npm run test:workspace:postgres
```

The last command needs a disposable PostgreSQL database with permission to create schemas. It starts a loopback HTTP server and exercises real transactions and notifications. Never use a production database for tests.
