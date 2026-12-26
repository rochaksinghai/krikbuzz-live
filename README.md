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
- Recorded over-by-over scoring analytics.
- Real-time ball-by-ball WebSocket delivery.
- Persistent sequence numbers and reconnect replay.
- Fan authentication and administrator authorization.
- Transactional next-over predictions and leaderboard.
- Real-time fan chat with AI moderation of custom messages.
- Server-approved quick reactions that remain available
  during AI provider outages.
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

### Automated Test Results

| Test Suite | Result |
|---|---:|
| Backend | 453 passed across 31 suites |
| Frontend | 35 passed |
| Combined | 488 passed |
| Production frontend build | Passed |
| Backend dependency audit | 0 reported vulnerabilities |
| Frontend dependency audit | 0 reported vulnerabilities |

### Public WebSocket Performance

Benchmark application revision: aa63476.

| Metric | Result |
|---|---:|
| Concurrent clients | 50 |
| Consecutive balls | 10 |
| Expected deliveries | 500 |
| Received deliveries | 500 |
| Missing deliveries | 0 |
| Duplicate deliveries | 0 |
| Average latency upper bound | 129.95 ms |
| P95 latency upper bound | 138 ms |
| Maximum latency upper bound | 141 ms |
| Required latency threshold | 1000 ms |
| Reconnection recovery | 3 of 3 balls |
| Ordered replay | Passed |
| 300-ball batched replay | Passed |

Latency uses conservative database clock calibration
with 89 ms measurement uncertainty.

These are observed test results, not a guaranteed
service-level agreement.

### Distributed Cloud Verification

| Metric | Primary | Secondary |
|---|---:|---:|
| Concurrent clients | 25 | 25 |
| Expected deliveries | 250 | 250 |
| Received deliveries | 250 | 250 |
| Missing deliveries | 0 | 0 |
| Duplicate deliveries | 0 | 0 |
| Maximum latency upper bound | 245 ms | 138 ms |

All 500 expected deliveries were received across two
independent cloud instances.

Measured sequences: 10571 through 10580.

A chat message submitted to the primary API returned
HTTP 201 and was received exactly once on each instance
with identical message IDs, verifying Redis Pub/Sub.

- Primary: https://krikbuzz-live-7wvj.onrender.com
- Secondary: https://krikbuzz-live-gateway.onrender.com

The primary runs the simulator and background workers.
The secondary is a dedicated verification gateway.

### Additional Distributed Verification

Application revision: dc79878.

- Both independently deployed cloud instances connected.
- Commentary sequences 11737 through 11748 verified.
- Twelve matching commentary events on each instance.
- Twenty-four total WebSocket commentary deliveries.
- Zero duplicate deliveries among the matched events.
- Identical commentary text and source metadata.
- Database persistence verified for a representative event.
- All observed events used the grounded match-data source.

### Quota-Aware AI Commentary

- Default commentary batches support up to 24 deliveries.
- Optional compact AI enrichment supports up to 216
  deliveries per provider request.
- The model selects from database-grounded commentary
  options instead of inventing cricket facts.
- Validated selections are persisted atomically.
- Existing grounded fallback commentary remains available
  when the provider is unavailable.
- Redis preserves the recognized commentary source.
- Compact enrichment is disabled by default pending
  successful real-provider verification.

The 216-delivery capacity was verified with a mocked
provider. A real Gemini request encountered HTTP 429
because of provider quota exhaustion. Sustained production
compact-mode throughput remains unverified.

### AI and Bonus Verification

- Real Gemini Q&A verified in English, Hindi and Hinglish.
- Unsupported winner predictions refused.
- Normal chat accepted; abusive chat rejected with HTTP 422.
- Public commentary sample: 15 Gemini-generated,
  384 grounded fallback and one pending delivery.
- Gemini and fallback innings summaries verified.
- Completed summaries contain three grounded highlights.
- Public offline saved scorecard verified.
- English and Hindi speech recognition verified.
- Local and public cloud Redis distribution verified.
- Public wicket subscription activation verified.
- Real push provider acceptance verified.

Actual audible answer playback was verified in the
public application on 26 December 2026.

Actual operating-system notification display remains
unconfirmed.

### Frontend Reliability

- Fixed duplicate React component keys in the fan zone.
- Verified exactly one wicket notification panel after deployment.
- Added a regression test for distinct component keys.
- Corrected prediction display encoding.
- Live over-by-over analytics verified on desktop and
  at a 320px mobile viewport.
- Zero horizontal page and chart overflow observed.
- Audible answer playback confirmed in Chrome.
- Verified zero horizontal page overflow at 320px and 390px.
- Verified one notification panel in the signed-in
  320px mobile viewport.

### Quota-Resilient Fan Chat

Six exact cricket reactions are approved by the server.

These fixed reactions do not require an external AI
request and retain authentication, persistence, rate
limiting and WebSocket distribution.

Arbitrary user text still requires AI moderation.
During provider failure, unreviewed messages are rejected
rather than silently approved.

The four new chat regression tests passed locally.
Production quick-reaction verification is pending.

## Local Setup

Requirements:

- Node.js 20.19 or newer
- npm
- PostgreSQL 17
- Gemini API key for AI-dependent features

Create separate development and test databases:

- krikbuzz_live
- krikbuzz_live_test

Copy the root .env.example file to .env.

Configure DATABASE_URL and a strong JWT_SECRET.
Configure GEMINI_API_KEY for Gemini features.

Never commit private environment files or credentials.

Install dependencies from the repository root:

    npm ci --prefix backend --include=dev
    npm ci --prefix frontend --include=dev

Run database migrations:

    npm run db:migrate --prefix backend

Build the production frontend:

    npm run build --prefix frontend -- --mode production

For a local same-origin production preview, configure:

    NODE_ENV=production
    PORT=5055
    CORS_ORIGIN=http://localhost:5055
    SIMULATOR_ENABLED=true

Start the backend:

    npm start --prefix backend

Open:

    http://localhost:5055

The production server serves the React frontend,
REST API and WebSocket endpoint from one origin.

External AI, Redis and push features require their
respective environment configuration.

## Automated Tests

Create a root .env.test from .env.example.

Configure DATABASE_URL for the separate local
krikbuzz_live_test database.

Set NODE_ENV=test, PUSH_ENABLED=false and disable
external AI workers.

Run migrations against the isolated test database
before executing the tests.

The backend rejects unsafe test database configurations.

Backend:

    npm test --prefix backend -- --maxWorkers=2

Frontend, from the frontend directory:

    node --test tests/offlineSnapshot.test.js tests/voiceUtils.test.js tests/push.test.js tests/matchView.test.js tests/fanPanelKeys.test.js tests/overAnalytics.test.js

### Public WebSocket Regression

From the backend directory in PowerShell:

    $env:LIVE_API_URL = "https://krikbuzz-live-7wvj.onrender.com"
    npm run test:ws:live
    Remove-Item Env:LIVE_API_URL

The script verifies 50 concurrent clients, latency,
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
- Public cloud scaling was verified across two instances.
- The secondary gateway disables duplicate background workers.
- The deployment uses separate service URLs rather than
  one externally load-balanced gateway URL.
- Both services remain subject to free hosting limits.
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
