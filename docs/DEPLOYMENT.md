# Cloud Deployment

## Deployment Target

- Node.js web service: Render
- Persistent PostgreSQL: Neon
- HTTPS frontend, REST API and WebSocket: same origin
- Redis: optional for distributed instances

## Render Configuration

Runtime: Node
Branch: main
Root directory: repository root
Health check path: /api/health

Build command:

    npm ci --prefix backend --omit=dev && npm ci --prefix frontend --include=dev && NODE_ENV=production npm run build --prefix frontend -- --mode production

Start command:

    test -n "$RENDER_EXTERNAL_URL" && export CORS_ORIGIN="$RENDER_EXTERNAL_URL" && npm run db:migrate --prefix backend && exec node backend/src/server.js

## Required Environment Configuration

Configure credentials through the hosting dashboard.

- NODE_ENV=production
- NODE_VERSION=22.x
- DATABASE_URL
- JWT_SECRET
- JWT_EXPIRY=1d
- DEMO_MATCH_ID=demo
- BALL_INTERVAL_MS=2500
- SIMULATOR_ENABLED=true
- AI_PROVIDER=gemini
- GEMINI_API_KEY
- GEMINI_MODEL
- AI_COMMENTARY_ENABLED=true
- AI_QA_ENABLED=true
- AI_COMMENTARY_INTERVAL_MS=30000
- PUSH_ENABLED=true
- VAPID_SUBJECT
- VAPID_PUBLIC_KEY
- VAPID_PRIVATE_KEY

Render provides PORT and RENDER_EXTERNAL_URL.

The database connection must use TLS with certificate verification.
Cloud credentials must never be committed to the repository.

## Post-Deployment Verification

- Public HTTPS frontend.
- Health endpoint.
- Live ball delivery.
- 50-client WebSocket fan-out.
- Reconnect and sequence replay.
- Fan signup and login.
- Prediction and leaderboard.
- Chat moderation.
- Live AI commentary and match questions.
- Completed innings highlights.
- Offline scorecard.
- Notification subscription and real device delivery.

## Availability Limitations

Free hosting is suitable for evaluation and demonstration,
but does not guarantee uninterrupted operation.

Render free services can sleep after inactivity.
Neon free compute and data transfer allowances are finite.
The simulator pauses whenever the hosting process stops.

The public deployment must be monitored during the
assessment period. No perpetual uptime guarantee is claimed.

## Status

Public deployment verified on 26 December 2026.

- URL: https://krikbuzz-live-7wvj.onrender.com
- Application revision: abcbab2
- Public health API: passed.
- Premium responsive dashboard: deployed.
- Live simulation progression: verified.
- Public WebSocket delivery: 500 of 500 events.
- Maximum latency upper bound: 211 ms.
- Reconnection and historical replay: passed.
- Real Gemini Q&A and moderation: verified.
- Gemini and fallback summaries: verified.
- Public offline scorecard: verified.

The deployed service uses a single backend instance.

Actual notification display, audible answer playback
and production multi-instance Redis verification
remain separate tasks.

Free-tier hosting does not guarantee uninterrupted
availability throughout the assessment period.
