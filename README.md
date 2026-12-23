# Krikbuzz Live

A mobile-first, real-time simulated cricket match centre
with AI-powered insights and interactive fan engagement.

## Features

- Continuous simulated T20 cricket matches.
- Real-time ball-by-ball WebSocket delivery.
- Persistent sequence numbers and reconnect replay.
- Fan authentication and administrator authorization.
- Transactional next-over predictions and leaderboard.
- Real-time fan chat with AI moderation.
- Database-grounded Gemini commentary.
- Natural-language match questions.
- Automated three-highlight innings summaries.
- Optional Redis cross-instance event distribution.
- Installable PWA with an offline saved scorecard.
- English and Hindi voice questions.
- Spoken AI answers using browser speech synthesis.
- Opt-in background wicket notifications.

The match data and players are fictional simulation data,
not real-world live cricket scores.

## Technology Stack

| Layer | Technology |
|---|---|
| Frontend | React, Vite, CSS |
| Backend | Node.js, Express |
| Database | PostgreSQL |
| Real-time | Native WebSockets |
| AI | Google Gemini |
| Distributed events | Redis |
| Offline support | Service Worker, Web App Manifest |
| Notifications | Web Push, VAPID |
| Testing | Vitest, Supertest, Node Test Runner |

## Local Verification

- 361 backend automated tests passed across 25 suites.
- 22 frontend automated tests passed.
- 383 total automated tests passed.
- 50-client local WebSocket test delivered 150 events,
  with a maximum observed latency of 44 ms.
- Live Gemini batch generated 24 grounded commentaries
  in one generation call in approximately 4 seconds.
- Real PostgreSQL verification of player statistics.
- Offline scorecard verified in Chrome with network disabled.
- Hindi voice recognition verified in Chrome.
- Real Web Push provider accepted two wicket notification requests.
- Production frontend build passed.

Local performance measurements do not guarantee identical
public cloud performance.

## Local Setup

Requirements:

- Node.js 20.19 or newer
- npm
- PostgreSQL 17
- Gemini API key for AI-dependent features

Create separate development and test databases:

- krikbuzz_live
- krikbuzz_live_test

Create a root .env using .env.example.
Configure DATABASE_URL and a strong JWT_SECRET.

Never commit environment files or API credentials.

Install dependencies:

    npm ci --prefix backend --include=dev
    npm ci --prefix frontend --include=dev

Run database migrations:

    npm run db:migrate --prefix backend

Build the frontend in production mode:

    npm run build --prefix frontend -- --mode production

Set NODE_ENV=production and configure CORS_ORIGIN
to match the public application origin.

Start the backend:

    npm start --prefix backend

The production server serves the React frontend,
REST API and WebSocket endpoint from one origin.

## Automated Tests

Configure .env.test with the isolated local test database.

The backend rejects unsafe database configurations
when NODE_ENV=test.

Backend:

    npm test --prefix backend

Frontend, from the frontend directory:

    node --test tests/offlineSnapshot.test.js tests/voiceUtils.test.js tests/push.test.js

## Main API Endpoints

| Method | Endpoint |
|---|---|
| GET | /api/health |
| POST | /api/auth/signup |
| POST | /api/auth/login |
| GET | /api/auth/me |
| GET | /api/matches |
| GET | /api/matches/:id |
| GET | /api/matches/:id/balls?since=0 |
| GET | /api/matches/:id/predictions/window |
| POST | /api/matches/:id/predictions |
| GET | /api/matches/:id/predictions |
| GET | /api/matches/:id/leaderboard |
| GET | /api/matches/:id/chat |
| POST | /api/matches/:id/chat |
| POST | /api/matches/:id/ask |
| GET | /api/matches/:id/innings-summaries |
| GET | /api/matches/:id/push-key |
| POST | /api/matches/:id/push-subscriptions |
| POST | /api/matches/:id/push-subscriptions/unsubscribe |
| POST | /api/matches/:id/simulate |

WebSocket:

    /ws?matchId=demo&since=0

Protected operations require a valid bearer token and
the appropriate user role.

## Documentation

- [Architecture](ARCHITECTURE.md)
- [AI usage and verification](docs/AI_USAGE.md)
- [Cloud deployment](docs/DEPLOYMENT.md)

## Known Limitations

- Cricket matches are simulations.
- AI highlights and commentary are asynchronous.
- Gemini availability and quotas affect AI coverage.
- Offline mode shows saved data, not live scores.
- Browser speech and notification support varies.
- Wicket push notifications are best-effort.
- Provider acceptance does not guarantee device display.
- Free cloud hosting can sleep or reach resource quotas.
- Public cloud performance verification remains pending.

## Assessment Deadline

27 December 2026, 11:59 PM IST.
