# AI Usage Log

## 22 December 2026

Tool: ChatGPT

Usage:
- Problem statement analysis
- Technology stack selection
- Development planning
- Initial architecture proposal
- Environment setup guidance
- PostgreSQL CLI troubleshooting
- Initial documentation drafting

All implemented features must be reviewed and understood
by the developer before submission.

### Phase 1 - Backend Foundation

AI assistance:
- Backend dependency selection
- npm vulnerability remediation guidance
- Environment validation implementation
- Express application and HTTP server implementation
- Health API contract implementation
- Centralized error handling
- Automated contract test implementation

Local verification:
- Node.js v20.19.6
- Vitest v4.1.12
- All 4 contract tests passed
- npm audit reported zero vulnerabilities
- GET /api/health returned the required response

### Phase 2 - Database Architecture

AI assistance:
- PostgreSQL relational schema design
- Database constraints and indexes
- Connection pooling and transaction management
- Checksum-based migration runner
- Demo match seed data
- Isolated test database configuration
- Database safety guards
- Database integration test implementation
- Environment configuration troubleshooting

Local verification:
- PostgreSQL 17.5
- Dedicated non-superuser database role
- 10 database tables
- 2 successfully applied migrations
- Migration idempotency verified
- 22 fictional demo players
- Separate development and test databases
- Unsafe test database configuration rejected
- Transaction commit and rollback verified
- Duplicate email prevention verified
- Duplicate prediction prevention verified
- 13 automated tests passed
- npm audit reported zero vulnerabilities

### Phase 3 - Authentication and Authorization

AI assistance:
- Authentication architecture design
- JWT signing and verification utilities
- bcrypt password hashing implementation
- Request validation using Zod
- Authentication service and controllers
- Database-backed role authorization
- Authentication rate limiting
- Secure administrator provisioning CLI
- Password and JWT security tests
- Authentication API contract tests
- Local authentication troubleshooting

Local verification:
- Separate development and test JWT secrets
- 96-character randomly generated signing secrets
- Password hashing and verification
- Fan registration and login
- Administrator provisioning and login
- Bearer token authentication
- Authenticated user profile retrieval
- Duplicate email prevention
- Unauthorized role injection prevention
- Invalid and expired token rejection
- Database-backed permission verification
- Fan access denied on test-only admin endpoint
- Admin access allowed on test-only admin endpoint
- 49 automated tests passed
- npm audit reported zero vulnerabilities

Known limitations:
- Authentication rate limiting uses an in-memory store
- Rate limiting is bypassed during automated tests
- Production reverse proxy configuration is pending
- Actual simulator endpoint authorization is pending
- Production administrator credentials are not configured
