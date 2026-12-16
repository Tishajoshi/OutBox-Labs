<div align="center">

# ✉️ ReachInbox

### A calmer way to schedule outbound email.

Compose a campaign once. Validate recipients, choose a start time and pace, then let a persistent queue handle delivery and status tracking.

<br />

**React + TypeScript** · **Express + Node.js** · **PostgreSQL + Prisma** · **BullMQ + Redis**

</div>

---

## At a glance

ReachInbox is a full-stack email scheduling application with a mailbox dashboard, authenticated API, persistent schedule, and background worker.

| Capability | What it does |
| --- | --- |
| Campaign scheduling | Imports recipients from CSV or text, removes duplicates, and schedules up to 10,000 addresses per request. |
| Sender assignment | Assigns active senders round-robin across each campaign. |
| Durable scheduling | Stores email records in PostgreSQL and enqueues one delayed BullMQ job per email in Redis. |
| Delivery pacing | Enforces queue-wide spacing and an atomic per-sender hourly cap. Rate-limited jobs are delayed to the next UTC hour. |
| Production delivery | Sends via Brevo's HTTPS API when `NODE_ENV=production`; it does not use SMTP in production. |
| Local delivery testing | Uses Ethereal test accounts in development. Messages are previews, not real inbox delivery. |
| Search | Indexes email records in Elasticsearch. PostgreSQL remains authoritative and search falls back to it when Elasticsearch is unavailable. |
| Integrations | Google OAuth for sign-in and optional Slack incoming-webhook alerts for hourly limits. |

## Architecture

```mermaid
flowchart LR
    Browser["Browser<br/>React + Vite + TypeScript"]
    Vercel["Vercel<br/>SPA hosting + /api rewrite"]
    API["Express API<br/>Railway"]
    Worker["BullMQ worker<br/>Railway process"]
    PG[("PostgreSQL<br/>Prisma / source of truth")]
    Redis[("Redis<br/>BullMQ + sessions + rate limits")]
    ES[("Elasticsearch<br/>search index")]
    Google["Google OAuth"]
    Brevo["Brevo HTTPS API<br/>production delivery"]
    Ethereal["Ethereal SMTP<br/>development previews"]
    Slack["Slack webhook<br/>optional alerts"]

    Browser -->|"HTTPS / same-origin API"| Vercel
    Vercel -->|"/api/* proxy"| API
    API <-->|"session store"| Redis
    API <-->|"users, senders, emails"| PG
    API -->|"delayed jobs"| Redis
    Redis -->|"scheduled-emails queue"| Worker
    Worker <-->|"load / update email status"| PG
    Worker -->|"index status and content"| ES
    API -->|"search"| ES
    API -->|"fallback search"| PG
    API <-->|"sign-in / callback"| Google
    Worker -->|"NODE_ENV=production"| Brevo
    Worker -->|"NODE_ENV=development"| Ethereal
    Worker -->|"hourly-cap alert (optional)"| Slack
```

### What happens when a campaign is scheduled

```mermaid
sequenceDiagram
    actor User
    participant UI as React dashboard
    participant API as Express API
    participant DB as PostgreSQL
    participant Q as Redis / BullMQ
    participant Worker as Email worker
    participant Provider as Brevo or Ethereal
    participant Search as Elasticsearch

    User->>UI: Compose and submit campaign
    UI->>API: POST /api/emails/schedule
    API->>API: Validate fields; normalize and deduplicate recipients
    API->>DB: Create SCHEDULED email rows in batches
    API->>Q: Add one delayed job per email
    API-->>UI: 202 Accepted + scheduled count
    API->>Search: Best-effort indexing

    Q->>Worker: Due email job
    Worker->>DB: Load email and sender
    Worker->>Q: Atomically reserve hourly sender capacity
    alt Hourly cap reached
        Worker->>DB: Move scheduledAt to next UTC hour
        Worker->>Q: Delay job until next UTC hour
    else Capacity available
        Worker->>DB: Claim SCHEDULED → SENDING
        Worker->>Provider: Send message
        alt Provider accepts message
            Worker->>DB: Set SENT, sentAt; clear error
        else Provider returns an error
            Worker->>DB: Set FAILED and save error
        end
        Worker->>Search: Best-effort status indexing
    end
```

PostgreSQL is the source of truth. Both the API and worker reconcile `SCHEDULED` database rows into Redis at startup, so a queue interruption does not permanently lose scheduled work. Search indexing errors are logged and do not make a successful database operation fail.

### Email status lifecycle

```mermaid
stateDiagram-v2
    [*] --> SCHEDULED: Campaign saved
    SCHEDULED --> SCHEDULED: Hourly limit reached / defer
    SCHEDULED --> SENDING: Worker claims job
    SENDING --> SENT: Provider accepts message
    SENDING --> FAILED: Delivery throws an error
```

`SENT` means the configured provider accepted the request; it does not guarantee inbox placement. In production, provider errors are stored in `Email.error`. BullMQ is configured for one attempt per job (`attempts: 1`); failed emails are not automatically retried.

### Data model

```mermaid
erDiagram
    USER ||--o{ SENDER : owns
    USER ||--o{ EMAIL : schedules
    SENDER ||--o{ EMAIL : sends

    USER {
        string id PK
        string googleId UK
        string email UK
        string name
        string slackWebhookUrl
        datetime createdAt
    }
    SENDER {
        string id PK
        string userId FK
        string email
        boolean active
        int maxPerHour
        string smtpUser
        string smtpPass
    }
    EMAIL {
        string id PK
        string userId FK
        string senderId FK
        string recipient
        string subject
        text body
        datetime scheduledAt
        datetime sentAt
        EmailStatus status
        text error
        int hourlyLimit
    }
```

## Repository map

```text
.
├── README.md
├── .gitignore                      # Excludes local secrets, dependencies, and build output
├── docker-compose.yml             # Local PostgreSQL, Redis, Elasticsearch
├── railway.json                   # Railway config when service root is repository root
├── package-lock.json               # Empty root lockfile; dependencies are per project
├── backend/
│   ├── .env.example               # Backend configuration template
│   ├── railway.json               # Alternative Railway config with backend as service root
│   ├── package.json               # API, worker, Prisma, build and test scripts
│   ├── package-lock.json          # Locked backend dependencies
│   ├── tsconfig.json              # Backend TypeScript compiler settings
│   ├── prisma/
│   │   ├── schema.prisma          # User, Sender, Email models and statuses
│   │   └── migrations/            # Versioned PostgreSQL schema migrations
│   ├── tests/
│   │   └── rateLimiter.test.ts    # UTC hour-window tests
│   └── src/
│       ├── app.ts                 # Express middleware, sessions, health, queue UI
│       ├── server.ts              # HTTP server and API-side queue reconciliation
│       ├── worker.ts              # Worker process and worker-side reconciliation
│       ├── startAll.ts            # Runs migrations and starts API + worker
│       ├── auth/
│       │   └── passport.ts        # Google OAuth and session serialization
│       ├── config/
│       │   ├── db.ts              # Prisma client
│       │   ├── elastic.ts         # Elasticsearch client and index name
│       │   ├── env.ts             # Runtime environment validation
│       │   └── redis.ts           # Redis connection
│       ├── middlewares/
│       │   └── auth.middleware.ts # Authenticated-route guard
│       ├── queue/
│       │   ├── emailQueue.ts      # BullMQ queue and job defaults
│       │   ├── emailWorker.ts     # Worker concurrency and pacing
│       │   └── processors/
│       │       └── sendEmail.processor.ts # Per-email delivery lifecycle
│       ├── routes/
│       │   └── index.ts           # Auth, email, sender, and Slack endpoints
│       ├── scripts/
│       │   ├── reindexElastic.ts  # Rebuild search index from PostgreSQL
│       │   └── seedSenders.ts     # Create local test senders for a user
│       ├── services/
│       │   ├── mailer.service.ts  # Brevo production / Ethereal development
│       │   ├── rateLimiter.service.ts # Atomic Redis hourly cap
│       │   ├── scheduler.service.ts  # Persistence, sender selection, queueing
│       │   ├── search.service.ts # Elasticsearch indexing and DB fallback
│       │   └── slack.service.ts  # Slack OAuth and hourly-limit alerts
│       ├── types/
│       │   └── express.d.ts       # Express session user type
│       └── utils/
│           └── time.ts            # UTC hourly-window calculation
└── frontend/
    ├── .env.example               # Optional local API URL
    ├── index.html                 # Vite HTML entry
    ├── package.json               # React/Vite build scripts
    ├── package-lock.json          # Locked frontend dependencies
    ├── vercel.json                # SPA fallback and backend API rewrite
    ├── vite.config.ts             # Local dev server and API proxy
    ├── tsconfig.json              # Frontend TypeScript settings
    └── src/
        ├── App.tsx                # Dashboard, login, campaign composer
        ├── api.ts                 # Typed API client and URL selection
        ├── main.tsx               # React entry point
        ├── styles.css             # Application styling
        └── vite-env.d.ts          # Vite environment type declarations
```

## Run locally

### Prerequisites

- Node.js 20+ and npm
- Docker with Docker Compose
- Google OAuth credentials to sign in
- A Slack app only if you want Slack rate-limit alerts

### 1. Start the local dependencies

From the repository root:

```sh
docker compose up -d
```

This starts PostgreSQL, Redis, and Elasticsearch using the ports and credentials in [`docker-compose.yml`](./docker-compose.yml). These containers are intended for local development; Elasticsearch security is disabled in this Compose configuration.

### 2. Configure the backend

Copy [`backend/.env.example`](./backend/.env.example) to `backend/.env`, then set the required local values:

```dotenv
NODE_ENV=development
PORT=4000
FRONTEND_URL=http://localhost:5173
SESSION_SECRET=replace-with-a-random-string-of-at-least-16-characters
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/reachinbox?schema=public
REDIS_URL=redis://localhost:6379
ELASTICSEARCH_URL=http://localhost:9200
GOOGLE_CALLBACK_URL=http://localhost:4000/api/auth/google/callback
GOOGLE_CLIENT_ID=your-google-oauth-client-id
GOOGLE_CLIENT_SECRET=your-google-oauth-client-secret
```

Create a Google OAuth web client and add this authorized redirect URI:

```text
http://localhost:4000/api/auth/google/callback
```

Install dependencies, apply the existing Prisma migrations, and start the API:

```sh
cd backend
npm ci
npm run prisma:generate
npm run prisma:migrate
npm run dev
```

### 3. Start the worker

In another terminal:

```sh
cd backend
npm run dev:worker
```

The API and worker are separate processes in local development. Keep both running to schedule and process emails.

### 4. Start the dashboard

In a third terminal:

```sh
cd frontend
npm ci
npm run dev
```

Open [http://localhost:5173](http://localhost:5173), sign in with Google, add a sender, and compose a campaign. The Vite dev server proxies `/api` to `http://localhost:4000`; set `VITE_API_URL` in `frontend/.env` only if your local API uses another origin.

In development, the sender endpoint creates an Ethereal test account and mail is sent through Ethereal SMTP. Inspect the preview URL printed by the backend worker; these messages are not delivered to real recipients.

## Configuration reference

The backend validates the settings in [`backend/src/config/env.ts`](./backend/src/config/env.ts) at startup. `EMAIL_API_KEY` and `EMAIL_FROM` are read directly by the mailer/sender service and are required for production delivery.

| Variable | Required | Default / usage |
| --- | :---: | --- |
| `NODE_ENV` | No | `development`; set to `production` on Railway to select Brevo delivery and secure cookies. |
| `PORT` | No | `4000`; Railway may provide its own port. |
| `FRONTEND_URL` | Yes | Frontend origin(s), comma-separated if needed. The first non-empty origin is used for OAuth redirects. |
| `SESSION_SECRET` | No* | Local fallback exists; use a long random secret in production. |
| `DATABASE_URL` | Yes | PostgreSQL connection string used by Prisma. |
| `REDIS_URL` | Yes | Redis URL for sessions, BullMQ, and rate-limit counters. Supports `rediss://`. |
| `ELASTICSEARCH_URL` | Yes | Elasticsearch endpoint. PostgreSQL fallback is used if search is unavailable. |
| `ELASTICSEARCH_API_KEY` | No | Optional Elasticsearch API-key authentication. |
| `GOOGLE_CLIENT_ID` | For sign-in | Google OAuth client ID. |
| `GOOGLE_CLIENT_SECRET` | For sign-in | Google OAuth client secret. |
| `GOOGLE_CALLBACK_URL` | Yes | OAuth callback URL, e.g. `http://localhost:4000/api/auth/google/callback`. |
| `EMAIL_API_KEY` | Production | Brevo API key; required by the production mailer. |
| `EMAIL_FROM` | Production | Verified sender email used by Brevo and as the production sender record. |
| `ETHEREAL_HOST` | No | `smtp.ethereal.email`; development-only SMTP host. |
| `ETHEREAL_PORT` | No | `587`; development-only SMTP port. |
| `WORKER_CONCURRENCY` | No | `5`; maximum BullMQ worker concurrency. |
| `MIN_SEND_INTERVAL_MS` | No | `2000`; minimum queue-wide spacing between sends. |
| `MAX_EMAILS_PER_HOUR_PER_SENDER` | No | `200`; hard ceiling for an individual sender's hourly limit. |
| `SLACK_CLIENT_ID` | Optional | Slack OAuth app client ID. |
| `SLACK_CLIENT_SECRET` | Optional | Slack OAuth app secret. |
| `SLACK_REDIRECT_URI` | Optional | Slack callback, e.g. `https://<frontend-host>/api/slack/callback`. |
| `SLACK_STATE_SECRET` | No | Secret used to sign Slack OAuth state. |
| `ADMIN_USER` / `ADMIN_PASS` | Optional | Enables Basic Auth for the queue dashboard; signed-in sessions are also accepted. |
| `SEED_USER_ID` | Script only | Existing user ID used by `npm run seed:senders`. |

\* `SESSION_SECRET` and `SLACK_STATE_SECRET` have development defaults in code; always replace them with strong, unique secrets in production. `ETHEREAL_USER` and `ETHEREAL_PASS` are present in the environment schema for compatibility, but the development sender flow creates and stores per-sender Ethereal credentials.

### Delivery provider selection

| Runtime | Provider | Sender identity |
| --- | --- | --- |
| `NODE_ENV=development` | Ethereal SMTP | A generated Ethereal test account |
| `NODE_ENV=production` | Brevo HTTPS API (`POST /v3/smtp/email`) | `EMAIL_FROM` |
| `NODE_ENV=test` | Sending is not configured | The mailer rejects delivery rather than using SMTP |

Production does not require open SMTP egress. If Brevo returns a non-success response, the mailer throws; the worker marks the email `FAILED` and stores the provider error in `Email.error`.

## API reference

The API is mounted at `/api`. Email and sender routes require an authenticated Google session.

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/health` | Unauthenticated service health endpoint. |
| `GET` | `/api/auth/google` | Start Google OAuth sign-in. |
| `GET` | `/api/auth/google/callback` | Complete sign-in and return to the frontend. |
| `GET` | `/api/auth/me` | Return the current session user, or `null`. |
| `POST` | `/api/auth/logout` | Destroy the current session. |
| `GET` | `/api/emails?status=scheduled` | List scheduled email records (up to 500). |
| `GET` | `/api/emails?status=sent` | List sent and failed records (up to 500). |
| `POST` | `/api/emails/schedule` | Validate a campaign, persist email rows, and enqueue jobs. Returns `202`. |
| `GET` | `/api/emails/search?q=...&status=...` | Search email content and filter by scheduled/sent view. |
| `GET` | `/api/senders` | List the current user's sender records. |
| `POST` | `/api/senders/ethereal` | Add or return a sender. Uses `EMAIL_FROM` in production and Ethereal in development. |
| `GET` | `/api/slack/connect` | Start optional Slack incoming-webhook OAuth. |
| `GET` | `/api/slack/callback` | Complete Slack OAuth. |
| `GET` | `/api/slack/status` | Check whether Slack alerts are connected. |
| `DELETE` | `/api/slack` | Disconnect Slack alerts. |
| `GET` | `/admin/queues` | Bull Board queue inspection; requires a signed-in session or configured Basic Auth. |

### Schedule request

```json
{
  "subject": "A useful update",
  "body": "Hello there...",
  "recipients": ["person@example.com"],
  "startAt": "2030-01-01T10:00:00.000Z",
  "delayBetweenMs": 2000,
  "hourlyLimit": 100
}
```

`startAt` must be in the future. The API accepts 1–10,000 valid email addresses, normalizes them to lowercase, and removes duplicates. `delayBetweenMs` must be at least `MIN_SEND_INTERVAL_MS`; `hourlyLimit` cannot exceed `MAX_EMAILS_PER_HOUR_PER_SENDER`.

## Scheduling and reliability details

- Email rows are written to PostgreSQL in batches of 500 before jobs are added to Redis.
- Each BullMQ job uses its email row ID as a stable job ID. Queue jobs are removed after completion, while failed jobs remain available for inspection.
- If adding jobs fails, the affected scheduled database records are marked `FAILED` with `Queue insertion failed`.
- API and worker startup both reconcile database rows still marked `SCHEDULED` into the queue.
- The worker reserves per-sender hourly capacity with a Redis Lua script and UTC-hour keys. A denied job remains scheduled and is deferred to the next UTC-hour boundary.
- Optional Slack notification is sent once per sender and UTC hour when the cap is first reached.
- Elasticsearch is a derived index. Indexing errors are logged without replacing or corrupting PostgreSQL records; search falls back to a database query.
- BullMQ is configured with one attempt. A failed provider send is persisted as `FAILED`; automatic provider retries are not enabled.

## Deployment

### Railway backend

The repository root [`railway.json`](./railway.json) is configured for a Railway service rooted at the repository root. It builds `backend/` and starts `start:all`. If you instead set Railway's service root directory to `backend/`, use [`backend/railway.json`](./backend/railway.json).

`start:all` applies committed Prisma migrations, then starts the HTTP API and worker. Configure these production variables in Railway:

- `NODE_ENV=production`
- `FRONTEND_URL=https://<your-vercel-host>`
- `SESSION_SECRET=<long-random-secret>`
- `DATABASE_URL=<managed-postgresql-url>`
- `REDIS_URL=<managed-redis-url>`
- `ELASTICSEARCH_URL=<elasticsearch-url>` (and `ELASTICSEARCH_API_KEY` if required)
- `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`
- `GOOGLE_CALLBACK_URL=https://<your-vercel-host>/api/auth/google/callback`
- `EMAIL_API_KEY`, `EMAIL_FROM` (Brevo production sending)

Set `ADMIN_USER` and `ADMIN_PASS` if Basic Auth access to `/admin/queues` is desired. Add Slack OAuth settings only if enabling Slack notifications. Never commit `.env` files or provider credentials.

In Google Cloud, register the callback URL above. In Brevo, configure/verify the sender address used for `EMAIL_FROM`. Railway must run a deployment built from the intended Git revision; changing code in the workspace alone does not update the live service.

### Vercel frontend

Deploy [`frontend/`](./frontend/) as the frontend project. [`frontend/vercel.json`](./frontend/vercel.json) serves the SPA and rewrites `/api/*` to the Railway backend. Update that rewrite destination if the Railway public URL changes. In production, the frontend uses same-origin `/api` requests; `VITE_API_URL` is only used for local development.

## Commands

Run backend commands from `backend/`:

| Command | Purpose |
| --- | --- |
| `npm ci` | Install the locked backend dependencies. |
| `npm run dev` | Run the API with `tsx` watch mode. |
| `npm run dev:worker` | Run the queue worker with `tsx` watch mode. |
| `npm run build` | Generate Prisma Client and compile TypeScript. |
| `npm test` | Run the backend Vitest suite. |
| `npm run prisma:generate` | Generate Prisma Client. |
| `npm run prisma:migrate` | Apply local development migrations. |
| `npm run start:all` | Apply production migrations and start API + worker. |
| `npm run reindex` | Rebuild Elasticsearch from PostgreSQL. |
| `npm run seed:senders` | Create up to three Ethereal senders for `SEED_USER_ID`. |

Run frontend commands from `frontend/`:

| Command | Purpose |
| --- | --- |
| `npm ci` | Install the locked frontend dependencies. |
| `npm run dev` | Start Vite on port `5173`. |
| `npm run build` | Type-check and create the production frontend bundle. |
| `npm run preview` | Preview the production build locally. |

## Local service addresses

| Service | Address | Notes |
| --- | --- | --- |
| Dashboard | `http://localhost:5173` | Vite development server |
| API | `http://localhost:4000` | Express API |
| Health | `http://localhost:4000/health` | Liveness/readiness response |
| Queue dashboard | `http://localhost:4000/admin/queues` | Bull Board, authenticated |
| PostgreSQL | `localhost:5432` | Local database `reachinbox` |
| Redis | `localhost:6379` | Queue, session, and rate-limit storage |
| Elasticsearch | `http://localhost:9200` | Local search index |

## Security and operations

- Keep all `.env` files and credentials out of Git. The repository ignores local environment files and includes only `.env.example` templates.
- Use unique production values for `SESSION_SECRET` and `SLACK_STATE_SECRET`; never use development defaults in a deployed environment.
- Restrict access to PostgreSQL, Redis, and Elasticsearch. The supplied Compose Elasticsearch instance disables security for local use only.
- Use a verified Brevo sender identity for `EMAIL_FROM`. Do not treat a Brevo API acceptance as proof of inbox delivery.
- Monitor `Email.status` and `Email.error` in PostgreSQL for delivery outcomes; use Bull Board to inspect queue state.
- `SENDING` records indicate a worker claimed the job. The current implementation does not automatically retry failed provider sends.

## Tech stack

| Layer | Technology |
| --- | --- |
| Frontend | React 18, TypeScript, Vite, Lucide, Papa Parse |
| API | Node.js, Express, TypeScript, Zod |
| Authentication | Passport Google OAuth 2.0, `express-session`, Redis session store |
| Database | PostgreSQL, Prisma |
| Queue and pacing | BullMQ, Redis, atomic Lua rate-limit script |
| Production email | Brevo SMTP Email API over HTTPS |
| Development email | Nodemailer + Ethereal test accounts |
| Search | Elasticsearch with PostgreSQL fallback |
| Notifications | Optional Slack incoming webhooks |
| Hosting configuration | Railway backend, Vercel frontend |
