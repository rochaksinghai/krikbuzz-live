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

## Core Data Model

| Parent | Dependent | Relationship |
|---|---|---|
| teams | players | One-to-many |
| teams | matches | Participating teams |
| matches | innings | One-to-many |
| innings | balls | One-to-many |
| innings | innings_simulation_state | One-to-one when initialized |
| users | predictions | One-to-many |
| innings | predictions | One-to-many |
| users | chat_messages | One-to-many |
| matches | chat_messages | One-to-many |
| balls | ai_jobs | Commentary jobs |
| innings | ai_jobs | Summary jobs |
| users | push_subscriptions | One-to-many |
| matches | push_subscriptions | One-to-many |
| ai_provider_state | ai_provider_requests | One-to-many |

Database integrity constraints:

- Unique match and delivery sequence.
- Unique match, cycle and innings number.
- At most one active innings per match.
- Unique fan, innings and over prediction.
- Unique commentary job per ball.
- Unique summary job per innings.
- Foreign keys protect relational integrity.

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

Default commentary generation processes batches of up to
24 deliveries.

An optional compact enrichment pipeline separates
grounded commentary availability from AI style selection.

    Recorded ball facts
           |
           v
    Grounded fallback commentary
           |
           v
    Optional compact Gemini batch
           |
           v
    Strict choice and identity validation
           |
           v
    Atomic PostgreSQL enrichment

The optional worker selects up to 216 recent fallback
deliveries and runs with a minimum 480-second job interval.

Provider failures do not remove existing commentary.
Already enriched deliveries are not overwritten.

Clients retrieve persisted commentary updates through
the existing commentary recovery mechanism instead of
receiving a burst of hundreds of additional socket events.

Redis preserves recognized commentary source metadata
and distinguishes events with different sources.

Compact mode remains disabled by default until real
provider verification succeeds.

Match questions are answered using bounded, database-grounded
facts and the corresponding match sequence.

Completed innings summaries contain exactly three unique
validated highlights.

Asynchronous jobs use database-backed claiming, retry scheduling
and stale-worker protection.

## AI Quota Management

Every external Gemini request reserves a persistent
PostgreSQL quota before contacting the provider.

| Application Limit | Value |
|---|---:|
| Daily request budget | 450 |
| Requests per minute | 10 |
| Commentary daily allocation | 180 |
| Summary daily allocation | 96 |
| Q&A daily allocation | 60 |
| Chat daily allocation | 100 |

Background AI requests are paced.

Transient provider errors receive at most one guarded
retry. Retries consume the existing quota allocation.

HTTP 429 activates a shared provider cooldown.

Commentary, summaries and supported match questions
retain database-grounded fallback behavior.

Chat moderation fails closed for arbitrary user text
when the provider is unavailable.

A small server-owned list of six exact pre-approved
cricket reactions remains available without external
AI calls.

The same five-message-per-ten-second rate limit,
fan authorization, persistence and event publication
path applies to both reactions and custom chat.

Modified or appended text is not considered an approved
reaction and must pass normal AI moderation.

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
Distributed deployments use Redis Pub/Sub.

The verified cloud deployment consists of:

    Primary API + Simulator ----> PostgreSQL
             |
             v
        Redis Pub/Sub
             |
             v
    Secondary WebSocket Gateway ----> PostgreSQL

Both instances deliver events to their connected fans.

Only the primary runs the simulator and background workers.
PostgreSQL provides durable ball storage and replay.
Redis distributes notifications between instances.
Database polling provides missed-notification recovery.

Public cloud capacity, reverse-proxy configuration,
external provider availability and sustained uptime require
environment-specific verification.

## Scaling to 100,000 Concurrent Fans

The first likely bottleneck is WebSocket fan-out,
connection memory, network bandwidth and backpressure.

At one simulated ball every 2.5 seconds, 100,000
connected fans require approximately 40,000 ball
event deliveries per second.

Proposed scaling strategy:

1. Separate simulation workers and WebSocket gateways.
2. Horizontally scale gateways behind a load balancer.
3. Distribute committed events through Redis.
4. Reuse serialized events across subscribers.
5. Enforce bounded socket buffers and backpressure.
6. Recover missed events from PostgreSQL history.
7. Cache public match snapshots and reduce REST polling.
8. Load-test Redis, database connections and network egress.
9. Introduce historical data retention policies.

These are proposed scaling improvements, not a claim
that the current deployment supports 100,000 fans.

Verified single-instance benchmark:

- 50 concurrent clients.
- 500 of 500 successful deliveries.
- Maximum latency upper bound: 141 ms.

Verified distributed benchmark:

- 25 clients connected to each cloud instance.
- 500 of 500 successful deliveries.
- Zero missing or duplicate events.
- Primary maximum latency upper bound: 245 ms.
- Secondary maximum latency upper bound: 138 ms.
- Identical chat message delivered once on each instance.
- Twelve identical grounded commentary events delivered
  to each instance at revision dc79878.
- Zero duplicates among the matched commentary events.
- Commentary source and representative persistence verified.

These measurements are observed test results,
not maximum capacity guarantees.
