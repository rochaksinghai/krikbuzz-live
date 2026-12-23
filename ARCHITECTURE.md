# Krikbuzz Live - System Architecture

## System Overview

    React PWA
      |
      | HTTPS REST + WebSocket
      |
    Node.js / Express
      |
      +-- Authentication and role authorization
      +-- Cricket simulation scheduler
      +-- Prediction engine
      +-- Fan chat and moderation
      +-- WebSocket event hub
      +-- AI commentary and summary workers
      +-- Wicket notification worker
      |
      +-- PostgreSQL (authoritative persistent state)
      +-- Redis (optional distributed event bridge)
      +-- Gemini API
      +-- Browser Web Push services

## Persistent Match State

PostgreSQL stores match cycles, innings, deliveries,
player information, predictions, chat messages,
AI jobs and push subscriptions.

The simulator records each delivery in a transaction.
Match sequence numbers increase monotonically across cycles.

Persistent simulation state permits recovery after a process
restart without restarting the match from zero.

## Real-Time Delivery

The WebSocket hub distributes committed ball events
to subscribers of the corresponding match.

Clients reconnect with their last observed sequence.
Missing deliveries are recovered from database history.

Sequence checks prevent duplicate ball delivery.
Commentary events do not advance the ball sequence.

Optional Redis Pub/Sub transports events between instances.
PostgreSQL remains the authoritative replay source.

## Fan Engagement

Fan accounts use password hashing and signed JWTs.

The backend validates authorization and prediction windows.
Predictions are locked and scored transactionally.

Correct predictions receive 10 points.
Adjacent predictions receive 3 points.

Chat messages are rate limited and moderated before persistence.
Provider failure prevents unmoderated chat publication.

## AI Architecture

AI never determines the simulation outcome.

Gemini selects validated commentary options derived from
recorded deliveries, rather than inventing scores or players.

Commentary generation processes batches of up to 24 deliveries.

Match questions are answered using bounded, database-grounded
facts and the corresponding match sequence.

Completed innings summaries contain exactly three unique
validated highlights.

Asynchronous jobs use database-backed claiming, retry scheduling
and stale-worker protection.

## Offline and Accessibility

A service worker caches offline scorecard assets.

Browser storage preserves the latest public score snapshot
without storing authentication tokens.

Offline data is explicitly labelled as saved data.

Voice input supports English and Hindi where browser speech
recognition is available.

Answers can be read using browser text-to-speech.

## Wicket Notifications

Authenticated fans can register browser push subscriptions.

VAPID identifies the application to supported push providers.

The notification worker reads persisted wicket events.
Per-subscription sequence cursors and database row locks prevent
multiple workers from claiming the same delivery.

The worker advances a cursor before attempting delivery.
This deliberately prioritizes duplicate prevention over
guaranteed notification delivery.

Expired browser subscriptions are removed automatically.

Subscription endpoint and encryption key validation restrict
outbound destinations to supported notification providers.

The service worker displays notifications and opens the
application when selected.

There is a configured maximum of 100 subscriptions per match
and five subscriptions per fan per match.

## Security

- Server-side role-based authorization.
- Hash-based password storage.
- Parameterized PostgreSQL queries.
- Request schema validation.
- Authentication and chat rate limiting.
- Restricted push provider endpoints.
- Environment-managed credentials.
- Isolated development and testing databases.
- Checksum-verified database migrations.
- Same-origin production architecture.

## Deployment

The application can run as one web service with PostgreSQL
and optional Redis.

A single-instance deployment does not require Redis.
Distributed deployments require a shared event transport.

Public cloud capacity, reverse-proxy configuration,
external provider availability and sustained uptime require
environment-specific verification.
