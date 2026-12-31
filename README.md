<div align="center">

<img src="public/icon.svg" alt="Bucket0 logo" width="72" height="72">

# Bucket0

**A file system for AI agents, and an encrypted drive for your own files.**

![React Router 8](https://img.shields.io/badge/React_Router-8-CA4245?logo=reactrouter&logoColor=white)
![React 19](https://img.shields.io/badge/React-19-20232a?logo=react)
![TypeScript 5.9](https://img.shields.io/badge/TypeScript-5.9-3178c6?logo=typescript&logoColor=white)
![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers-f38020?logo=cloudflare&logoColor=white)
![Postgres](https://img.shields.io/badge/Neon-Postgres-00e599?logo=postgresql&logoColor=white)
![License: AGPL-3.0](https://img.shields.io/badge/License-AGPL--3.0-blue)

[Live site](https://bucket0.com) · [Features](#features) · [How it works](#how-it-works) · [Quick start](#quick-start) · [Commands](#commands) · [Deploy](#deploy) · [Docs](#documentation)

</div>

---

Bucket0 is a cloud storage SaaS built with React Router, Hono and Cloudflare Workers. It stores encrypted files on
Cloudflare R2, manages external S3 buckets, supports team collaboration and subscription billing, and ships free
browser-based PDF, image and file tools.

## Features

- **Cloud storage.** AES-128-GCM encrypted uploads to Cloudflare R2, with chunked uploads for large files.
- **S3-compatible API.** Reach Bucket0 storage with the AWS CLI, SDKs or any S3 client (`s3.bucket0.com`).
- **External buckets.** Connect AWS, Cloudflare R2, DigitalOcean, Backblaze, Azure, MinIO and other S3-compatible providers.
- **Team workspaces.** Shared storage with granular permissions, activity logs and team chat.
- **File sharing.** Share links for files and folders, open to anyone or only to signed-in Bucket0 users.
- **AgentBucket.** A REST API for AI agents to upload, list, download and share files, move them into the Drive, and
  search text files by meaning.
- **Billing.** Subscription plans through Polar.
- **Free tools.** 25 browser-based PDF, image and file tools (merge, split, OCR, resize, lossless compress, unzip,
  metadata removal and more). Files never leave the device.

## How it works

```mermaid
flowchart LR
    B["Browser<br/>React Router app"]
    S["S3 clients<br/>AWS CLI, SDKs"]
    A["AI agents<br/>AgentBucket API"]
    W["Cloudflare Worker<br/>Hono + React Router SSR"]
    D["Neon Postgres<br/>Drizzle ORM"]
    R["Cloudflare R2<br/>encrypted files"]
    Q["Queue<br/>thumbnail and index jobs"]
    M["Media container<br/>sharp, ffmpeg, ghostscript"]
    E["Embedding API<br/>memory search"]

    B --> W
    S --> W
    A --> W
    W --> D
    W --> R
    W -- "enqueue" --> Q
    Q -- "consume" --> W
    W -- "thumbnails" --> M
    W -- "index text" --> E
```

| Layer | Technology |
| --- | --- |
| Framework | React Router 8 (Vite, SSR) + Hono on Cloudflare Workers |
| Language | TypeScript |
| Database | Neon PostgreSQL + Drizzle ORM |
| Auth | Clerk |
| Storage | Cloudflare R2 + AWS S3 SDK |
| Billing | Polar |
| UI | React 19, Tailwind CSS 4, Radix UI, Framer Motion |

## Quick start

**You need** [Bun](https://bun.sh), Node.js 22.22+ (or 24), a PostgreSQL database ([Neon](https://neon.tech)
recommended), a Cloudflare R2 bucket, a [Clerk](https://clerk.com) application and a [Polar](https://polar.sh) account
for billing. [Docker](https://www.docker.com) must be running locally, because it builds the media container for
`bun run dev` and `bun run deploy`.

**1. Install the dependencies**

```bash
bun install
```

**2. Copy the environment variables**

```bash
cp .env.example .env.local
```

**3. Fill in `.env.local`** (see `.env.example` for every variable), then copy it to `.dev.vars`, which is what the
Worker reads at runtime. Generate the encryption keys with:

```bash
openssl rand -hex 16   # ENCRYPTION_KEY (file encryption)
openssl rand -hex 32   # CREDENTIAL_ENCRYPTION_KEY (S3 credentials)
```

**4. Create the schema.** The memory feature uses pgvector, so enable it first (Neon supports it out of the box):

```sql
CREATE EXTENSION IF NOT EXISTS vector;
```

```bash
bunx drizzle-kit push
```

`drizzle.config.ts` reads `DATABASE_URL` from `.env.local`.

**5. Start the development server**

```bash
bun run dev
```

Open the URL Vite prints (<http://localhost:5173> by default). The dev server simulates the queue, thumbnail bucket and
Durable Objects locally, and builds the media container from `media/Dockerfile`.

> [!TIP]
> To work without Docker, add `"dev": { "enable_containers": false }` to `wrangler.jsonc` and set `MEDIA_SERVICE_URL`
> in `.dev.vars` to a media service you run from `media/` (see [`media/README.md`](media/README.md)). Without it,
> thumbnail jobs fail and are retried.

## Commands

| Command | Description |
| --- | --- |
| `bun run dev` | Start the Vite dev server (the Worker runs in workerd) |
| `bun run build` | Run tests and build the client and Worker |
| `bun run preview` | Serve the production build locally |
| `bun run deploy` | Build and deploy with Wrangler |
| `bun run typecheck` | Route typegen + `tsc` |
| `bun run lint` | Run ESLint |
| `bun run test` | Run the Vitest test suite |
| `bunx drizzle-kit generate` | Generate a migration from schema changes |
| `bunx drizzle-kit push` | Sync the database schema with `db/schema.ts` |
| `bunx drizzle-kit studio` | Open Drizzle Studio |

## Project structure

```text
workers/app.ts      Cloudflare Worker entry
server/app.ts       Hono app, route mounting, guards, React Router fallback
server/routes/      API route handlers (cloud, s3, teams, polar, user, agent-bucket, .well-known)
web/root.tsx        Document shell and providers
web/routes.ts       Route table
web/routes/         Pages (dashboard, tools, docs, share, auth)
media/              Thumbnail service (sharp, ffmpeg, ghostscript), runs in a Cloudflare Container
db/schema.ts        Drizzle PostgreSQL schema
hooks/              Custom React state hooks
lib/                Business logic (cloud, s3, teams, payments, shared)
components/         React components
docs/               API and state management documentation
```

<details>
<summary><b>File and folder conventions</b></summary>

<br>

- Drive UI/API keys are relative to the user's Drive root, for example `photos/cat.jpg` or `photos/`.
- Persisted `cloud_files.fileKey` values include the storage prefix: `users/{userId}/{relativeKey}`.
- Folder paths are first-class rows in `cloud_folders`; `path` and `parentPath` are relative paths and folders always end with `/`.
- Use `folderPath` on `cloud_files` for folder-scoped listing instead of deriving folders from live R2 listings.
- New API routes live under `server/routes/api/{feature}/.../route.ts`; feature UI components live under `components/{feature}/`.
- Share-link code for Drive belongs under `server/routes/api/cloud/share/*` and `components/share/*`; team sharing remains under `server/routes/api/teams/*`.

</details>

## Documentation

| Document | Description |
| --- | --- |
| [`docs/API_DOCUMENTATION.md`](docs/API_DOCUMENTATION.md) | API endpoints, request/response formats, guards, error codes |
| [`docs/STATE_MANAGEMENT.md`](docs/STATE_MANAGEMENT.md) | State architecture, custom hooks, caching strategies |
| [`CLAUDE.md`](CLAUDE.md) | Architecture overview and development guidelines |

## Deploy

Bucket0 deploys as a single Cloudflare Worker. `wrangler.jsonc` expects these resources, which you create once in your
own Cloudflare account:

| Resource | Purpose |
| --- | --- |
| R2 bucket (your choice of name) | File storage, used through the S3 API with `R2_*` credentials |
| R2 bucket `bucket0-thumbnails` | Generated thumbnails |
| Queues `bucket0-background` and `bucket0-background-dlq` | Thumbnail and indexing jobs |
| `RATE_LIMITS` Durable Object | Created on first deploy |
| `MEDIA_CONTAINER` Container | Created on first deploy, built from `media/Dockerfile` (Docker must be running) |

Add your domains as `routes` in `wrangler.jsonc` if you don't want to use the `workers.dev` URL. Upload the runtime
secrets (the same keys as `.env.example`) with `wrangler secret put` or `wrangler secret bulk`, then:

```bash
bun run deploy
```

`HEALTH_CHECK_TOKEN` is optional. When set, `/api/health?check=bindings` checks the database, storage, auth, encryption
and the Cloudflare bindings, and the response never includes secret values.

> [!IMPORTANT]
> Before deploying, run `bun run typecheck`, `bun run build` and `bun run lint`, and make sure nothing sensitive ends up
> in a `NEXT_PUBLIC_*` variable. Those are bundled into the client.

> [!NOTE]
> Google Analytics is off unless you set `NEXT_PUBLIC_GA_MEASUREMENT_ID` at build time.

## Contributing

This repository is a public snapshot of the Bucket0 source. Issues and pull requests are welcome.

> [!CAUTION]
> For security problems, please email team@bucket0.com instead of opening a public issue.

## License

Bucket0 is licensed under the [GNU Affero General Public License v3.0](LICENSE). If you run a modified version as a
network service, the AGPL requires you to offer your users the source of that version.
