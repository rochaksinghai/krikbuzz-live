# Krikbuzz Live - Architecture

## Proposed Architecture

React Client
    |
REST API + Native WebSocket
    |
Node.js / Express Backend
    |
PostgreSQL

## Planned Components

- Authentication and role-based authorization
- Cricket simulation engine
- Persistent ball event storage
- WebSocket broadcast and reconnect replay
- Prediction engine and leaderboard
- Fan chat and AI moderation
- Asynchronous AI commentary
- Database-grounded match Q&A

## Design Principles

- PostgreSQL is the source of truth.
- Ball events have increasing sequence numbers.
- AI must never block the live feed.
- Authorization is enforced on the server.
- Predictions are locked transactionally.
- Required API contracts must remain unchanged.

## Status

Initial architecture proposal. Implementation pending.
