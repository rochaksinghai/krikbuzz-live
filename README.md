# Krikbuzz Live

A mobile-first, real-time simulated cricket match centre
with AI-powered insights and interactive fan engagement.

## Live Demo

- Website: https://krikbuzz-live-7wvj.onrender.com
- Health API: https://krikbuzz-live-7wvj.onrender.com/api/health
- Default match ID: demo

### Evaluator Access

Live scores, commentary, highlights and match questions
are publicly accessible.

Create a fan account using the Account section to test
predictions, chat and notification subscriptions.

Local administrators can be provisioned using:

    npm run admin:create --prefix backend

Configure ADMIN_NAME, ADMIN_EMAIL and ADMIN_PASSWORD
privately as environment variables.

No shared administrator credentials are published.

### Demo Fan Login

| Field | Value |
|---|---|
| Email | reviewer-434a3758f2f4@example.test |
| Password | Demo!25f4cab6ca454c15b88e2fff5c930c3b |
| Role | Fan |

This is an intentionally public, shared evaluation account
with no administrator privileges.

Evaluators can also register their own fan account for
independent predictions, chat and notification testing.
Do not enter personal information into the shared account.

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

## Verified Engineering Results

Verification date: 26 December 2026.
Application revision: abcbab2.

### Automated Tests

Create a root .env.test from .env.example.

Configure DATABASE_URL for the local krikbuzz_live_test
database and set NODE_ENV=test, PUSH_ENABLED=false
and disable external AI workers.

Run migrations against the isolated test database
with NODE_ENV=test before executing the tests.

The backend rejects unsafe test database configurations.

Backend:

    npm test --prefix backend -- --maxWorkers=2

Frontend, from the frontend directory:

    node --test tests/offlineSnapshot.test.js tests/voiceUtils.test.js tests/push.test.js tests/matchView.test.js

### Public WebSocket Regression

From the backend directory in PowerShell:

    $env:LIVE_API_URL = "https://krikbuzz-live-7wvj.onrender.com"
    npm run test:ws:live
    Remove-Item Env:LIVE_API_URL

The script verifies concurrent fan-out, latency bounds,
actual reconnection and historical replay.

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
- Free-tier Gemini limits prevent universal model-generated
  commentary coverage.
- Grounded fallback commentary is explicitly source-labelled.
- Hindi and Hinglish questions are supported; factual
  answers are currently rendered in English.
- The deployed service uses a single backend instance.
- Production multi-instance verification remains pending.
- Continuous service availability depends on hosting
  and external provider limits.

## Assessment Deadline

27 December 2026, 11:59 PM IST.

## Security Screening

Verified on 26 December 2026:

- No tracked private environment or key files.
- No matching private filenames across Git history.
- Credential pattern scan across 27 commits: no matches.
- Backend npm audit: zero reported vulnerabilities.
- Frontend npm audit: zero reported vulnerabilities.
- Private environment files protected through .gitignore.

These checks are limited security screening and do not
constitute a comprehensive security certification.
