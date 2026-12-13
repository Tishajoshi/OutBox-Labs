# ReachInbox

### A calmer way to schedule outbound email.

ReachInbox is a full-stack email scheduling workspace. Compose a message once, add a list of recipients, and let a persistent queue take care of delivery timing, sender rotation, and hourly limits. A React dashboard keeps scheduled and sent mail easy to find, while the API and worker run independently.

> **Built for local development and safe email-flow testing.** Messages use Ethereal test accounts, so they are captured for preview instead of being delivered to real inboxes.

## What’s inside

- **A focused mailbox dashboard** for scheduling, searching, and reviewing email records.
- **Google sign-in** with a per-user workspace for sender accounts and campaigns.
- **Bulk scheduling** with recipient validation, de-duplication, staggered send times, and round-robin sender selection.
- **A durable delivery queue** backed by BullMQ and Redis, with PostgreSQL as the source of truth.
- **Rate protection** with queue-wide send spacing and an atomic, per-sender hourly cap. Jobs over the cap are deferred to the next UTC hour rather than discarded.
- **Search that keeps working**: Elasticsearch powers email search, with a PostgreSQL fallback if the search index is unavailable.
- **Optional Slack alerts** when a sender first reaches its hourly cap.
- **A queue dashboard** for inspecting BullMQ jobs.

## How a scheduled message moves

1. The dashboard submits a campaign to the API.
2. The API validates and de-duplicates recipients, assigns senders, and records each message in PostgreSQL.
3. BullMQ stores one delayed job per message in Redis. On API or worker startup, scheduled database rows are reconciled back into the queue.
4. The worker reserves hourly sender capacity, observes the queue-wide send interval, and sends through Ethereal SMTP.
5. Delivery status is saved in PostgreSQL and indexed for search. Ethereal provides a preview link in the worker log.

## Get running locally

### Prerequisites

- Node.js 22.12+ (or 24+) and npm
- Docker Desktop with Docker Compose
- Google OAuth credentials for dashboard sign-in
- A Slack app only if you want rate-limit notifications

### 1. Start the supporting services

From the project root:

```powershell
docker compose up -d
```

Compose starts PostgreSQL, Redis, and Elasticsearch. Their data lives in named Docker volumes, so it remains available across container restarts.

### 2. Configure and start the API

In a terminal:

```powershell
Copy-Item backend/.env.example backend/.env
Set-Location backend
npm install
npx prisma generate
npx prisma migrate dev --name init
npm run dev
```

Before signing in, edit `backend/.env` and add `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`. Set `SESSION_SECRET` to a long, random value. The local callback URL for the Google OAuth web client must be:

```text
http://localhost:4000/api/auth/google/callback
```

The database, Redis, and Elasticsearch defaults match the supplied Compose stack. Slack is optional; its OAuth setup is described below.

### 3. Start the queue worker

Open another terminal in the project root:

```powershell
Set-Location backend
npm run dev:worker
```

Keep the API and worker running in separate terminals. The API accepts requests; the worker processes scheduled jobs.

### 4. Start the dashboard

Open a third terminal:

```powershell
Copy-Item frontend/.env.example frontend/.env
Set-Location frontend
npm install
npm run dev
```

Open [http://localhost:5173](http://localhost:5173), sign in with Google, add an Ethereal sender, and compose a message. Ethereal messages are test deliveries: inspect the preview URL printed by the worker rather than expecting mail in a real inbox.

## Local service addresses

| Service | Address | Purpose |
| --- | --- | --- |
| Dashboard | `http://localhost:5173` | React + Vite web app |
| API | `http://localhost:4000` | Express API and OAuth callbacks |
| Health check | `http://localhost:4000/health` | API readiness |
| Queue dashboard | `http://localhost:4000/admin/queues` | BullMQ job inspection after sign-in |
| PostgreSQL | `localhost:5432` | Persistent application data |
| Redis | `localhost:6379` | Queue and rate-limit state |
| Elasticsearch | `http://localhost:9200` | Email search index |

## Configuration

The backend validates its configuration at startup in `backend/src/config/env.ts`. See [`backend/.env.example`](backend/.env.example) and [`frontend/.env.example`](frontend/.env.example) for the complete variable lists.

| Setting | Default | What it controls |
| --- | --- | --- |
| `WORKER_CONCURRENCY` | `5` | Number of queue jobs processed concurrently |
| `MIN_SEND_INTERVAL_MS` | `2000` | Minimum spacing between sends across the queue |
| `MAX_EMAILS_PER_HOUR_PER_SENDER` | `200` | Hard hourly ceiling for each sender |
| `ELASTICSEARCH_URL` | `http://localhost:9200` | Elasticsearch endpoint |
| `ETHEREAL_HOST` / `ETHEREAL_PORT` | `smtp.ethereal.email` / `587` | Test SMTP endpoint |

An individual campaign can choose a lower hourly limit, but cannot exceed the configured hard ceiling. Slack notification support requires `SLACK_CLIENT_ID`, `SLACK_CLIENT_SECRET`, and `SLACK_REDIRECT_URI`; configure the Slack app’s redirect URL to match the latter.

## Deployment

### Railway backend

Create a Railway service from the repository and set its root directory to `backend`. Set these variables:

| Variable | Required | Purpose |
| --- | --- | --- |
| `NODE_ENV` | Yes | Set to `production` |
| `PORT` | Railway supplies | Express listen port |
| `FRONTEND_URL` | Yes | Exact Vercel frontend origin, `https://<vercel-app>.vercel.app` |
| `SESSION_SECRET` | Yes | Long random session signing secret |
| `DATABASE_URL` | Yes | Neon Postgres connection string |
| `REDIS_URL` | Yes | Redis Cloud `rediss://` URL |
| `ELASTICSEARCH_URL` | Yes | Elasticsearch endpoint |
| `ELASTICSEARCH_API_KEY` | Optional | Elasticsearch API key |
| `GOOGLE_CLIENT_ID` | Yes | Google OAuth client ID |
| `GOOGLE_CLIENT_SECRET` | Yes | Google OAuth client secret |
| `GOOGLE_CALLBACK_URL` | Yes | Vercel callback URL, `https://<vercel-app>.vercel.app/api/auth/google/callback` |
| `ETHEREAL_HOST` | Optional | Ethereal SMTP host |
| `ETHEREAL_PORT` | Optional | Ethereal SMTP port |
| `ETHEREAL_USER` | Optional | Reserved Ethereal credential override |
| `ETHEREAL_PASS` | Optional | Reserved Ethereal credential override |
| `WORKER_CONCURRENCY` | Optional | Worker concurrency |
| `MIN_SEND_INTERVAL_MS` | Optional | Queue-wide send spacing |
| `MAX_EMAILS_PER_HOUR_PER_SENDER` | Optional | Per-sender hourly ceiling |
| `SLACK_CLIENT_ID` | Optional | Slack OAuth client ID |
| `SLACK_CLIENT_SECRET` | Optional | Slack OAuth client secret |
| `SLACK_REDIRECT_URI` | Optional | Vercel Slack callback, `https://<vercel-app>.vercel.app/api/slack/callback` |
| `SLACK_STATE_SECRET` | Optional | Slack OAuth state signing secret |
| `ADMIN_USER` | Recommended | HTTP basic-auth dashboard user |
| `ADMIN_PASS` | Recommended | HTTP basic-auth dashboard password |

The Railway build command is `npm install && npm run build`. The start command runs migrations, then starts the API and worker together.

Google Cloud should register:

```text
https://<vercel-app>.vercel.app/api/auth/google/callback
```

Slack should register:

```text
https://<vercel-app>.vercel.app/api/slack/callback
```

Set `FRONTEND_URL` to the Vercel origin, for example `https://your-app.vercel.app`.

### Vercel frontend

Deploy the `frontend` directory. No frontend environment variable is required because API calls use `/api`. Replace `REPLACE_WITH_BACKEND_URL` in `frontend/vercel.json` with the Railway public backend origin, for example `https://your-app.up.railway.app`. Redeploy after setting it.

The queue dashboard at `/admin/queues` accepts either a logged-in session or HTTP basic auth. Set `ADMIN_USER` and `ADMIN_PASS` on Railway for reviewer access.

## API at a glance

All email and sender routes require an authenticated Google session.

| Method | Route | Description |
| --- | --- | --- |
| `GET` | `/api/auth/google` | Begin Google sign-in |
| `GET` | `/api/auth/me` | Read the current session |
| `POST` | `/api/auth/logout` | End the current session |
| `POST` | `/api/emails/schedule` | Validate and schedule a recipient batch |
| `GET` | `/api/emails?status=scheduled` or `?status=sent` | List email records |
| `GET` | `/api/emails/search?q=...&status=...` | Search email records |
| `GET` | `/api/senders` | List the current user’s senders |
| `POST` | `/api/senders/ethereal` | Create a test sender |
| `GET` | `/api/slack/connect` | Start optional Slack connection |
| `GET` | `/api/slack/status` | Check Slack connection status |
| `DELETE` | `/api/slack` | Disconnect Slack |

The scheduling request accepts `subject`, `body`, `recipients`, `startAt`, `delayBetweenMs`, and `hourlyLimit`. Recipients must be valid email addresses; duplicates are removed before scheduling. A maximum of 10,000 recipients is accepted per request.

## Useful commands

Run these from `backend/` unless noted:

```powershell
npm run build       # Type-check and compile the API and worker
npm test            # Run the backend test suite
npm run reindex     # Rebuild the Elasticsearch index from PostgreSQL
npm run seed:senders # Create three test senders for SEED_USER_ID
```

`seed:senders` requires `SEED_USER_ID` to identify an existing user. The frontend production build can be checked from `frontend/` with `npm run build`.

## Project map

```text
.
├── backend/
│   ├── prisma/          # PostgreSQL schema
│   ├── src/
│   │   ├── queue/       # BullMQ queue and worker
│   │   ├── routes/      # HTTP API and OAuth routes
│   │   └── services/    # Scheduling, SMTP, search, and rate limits
│   └── tests/           # Backend tests
├── frontend/
│   └── src/             # React dashboard
└── docker-compose.yml   # Local PostgreSQL, Redis, and Elasticsearch
```

## Reliability notes and trade-offs

- PostgreSQL is authoritative for scheduled messages. API and worker startup reconcile `SCHEDULED` rows into Redis, repairing a crash between database persistence and queue insertion.
- Queue job IDs are stable and based on email IDs. The worker claims a message with a `SCHEDULED → SENDING` transition before SMTP, which prevents duplicate jobs from sending the same row twice.
- SMTP cannot provide an idempotency guarantee at the exact moment a provider accepts a message. If a process stops during that acceptance/database-update boundary, the outcome can be ambiguous; `SENDING` records are not blindly retried.
- Rate-limit counters use Redis atomic operations and UTC-hour windows. A message that exceeds its sender’s cap is moved to the next window, not dropped.
- Campaigns with a common start time are inserted into PostgreSQL and Redis in batches of 500.
- Express uses its in-memory session store in this development setup. Restarting the API means signing in again, but does not erase queued email state.

## Before deploying

This repository is configured for local development, not as-is production infrastructure. The Compose Elasticsearch service has security disabled, the session store is in memory, and Ethereal is for test messages only. Do not expose the local services publicly. A production deployment should use secured managed services, persistent session storage, HTTPS, and a real SMTP provider.
