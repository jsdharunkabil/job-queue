# Job Queue

A background job queue built with TypeScript, Express and PostgreSQL. The API accepts jobs and workers process them in the background.

**Live:** https://YOUR-APP.onrender.com/health (free hosting, so the first request can take about a minute)

## Features

- Safe concurrent claiming with `FOR UPDATE SKIP LOCKED`
- Retries with exponential backoff (2, 4, 8, 16 seconds), then a dead-job state
- Recovery of jobs from crashed workers using a 30-second lease
- Idempotent enqueue with the `Idempotency-Key` header
- Optional API key on write requests

## Tech stack

TypeScript, Node.js, Express, PostgreSQL, Docker, Vitest, GitHub Actions

## How it works

```
Client -> API -> jobs table <- Workers
```

A job moves from `pending` to `processing`, then to `completed`. A failed job returns to `pending` until it has used all 5 attempts, then becomes `dead`.

## API

| Method | Path | Description |
|---|---|---|
| GET | `/health` | Health check |
| POST | `/jobs` | Create a job |
| GET | `/jobs/:id` | Get a job's status |
| POST | `/jobs/:id/retry` | Requeue a dead job |

If `API_KEY` is set, `POST` requests need an `X-API-Key` header.

Example request body:

```json
{ "type": "send_email", "payload": { "to": "a@example.com" } }
```

Email sending is simulated.

## Run locally

```bash
docker compose up --build
```

The API runs on http://localhost:3000. To run more workers:

```bash
docker compose up --build --scale worker=4
```

## Tests

The tests need PostgreSQL on port 5433 with a database named `jobqueue_test`.

```bash
npm ci
npm test
```

They cover job processing, duplicate requests, concurrent claiming, retries and crash recovery.

## Benchmark

400 jobs, each simulating 100 ms of I/O, on one machine with Docker Compose.

| Workers | Time | Jobs/s |
|---|---|---|
| 1 | 52.2 s | 7.7 |
| 2 | 24.6 s | 16.3 |
| 4 | 12.8 s | 31.4 |

## Design decisions and limitations

- **PostgreSQL as the queue:** jobs are stored durably without running a separate message broker.
- **At-least-once delivery:** a job can run more than once if a worker crashes after doing the work, so real handlers should be idempotent.
- **No lease renewal:** a job running longer than 30 seconds could be picked up again.
- **Hosted setup:** the free deployment runs the worker inside the API process, and it pauses when the service sleeps.