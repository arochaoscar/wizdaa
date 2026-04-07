# Time-Off Service

Core microservice that manages employee time-off requests and maintains balance integrity with an external HCM system. Part of the ExampleHR Time-Off Microservice project.

**Port:** 3000 | **Swagger UI:** http://localhost:3000/api

## Tech Stack

- **NestJS 11** (TypeScript 5) on Node.js 22
- **SQLite** via TypeORM (better-sqlite3) with optimistic locking
- **Axios** (`@nestjs/axios`) for HCM communication
- **class-validator** + **class-transformer** for DTO validation
- **@nestjs/swagger** for OpenAPI 3.0 documentation
- **Jest 29** + **Supertest 7** for testing

## Setup

```bash
npm install
```

### Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `NODE_ENV` | `development` | Environment mode |
| `DATABASE_PATH` | `./data/timeoff.db` | SQLite database file path |
| `HCM_BASE_URL` | `http://localhost:3001` | Mock HCM server URL |
| `HCM_TIMEOUT` | `5000` | HCM HTTP timeout in ms |
| `TYPEORM_SYNCHRONIZE` | -- | Set to `true` to force schema sync (used in Docker) |

## Run

```bash
npm run start:dev     # Development (watch mode)
npm run start         # Production
npm run start:debug   # Debug mode (--inspect)
```

Requires the [mock-hcm-server](../mock-hcm-server) to be running on port 3001 for HCM integration features.

## Module Architecture

```
AppModule
├── BalancesModule          — Per-employee per-location balance management
│   ├── BalancesController  — GET /balances/*,  PUT /balances/sync
│   └── BalancesService     — CRUD, reserve/release/confirm/reverse days
│
├── TimeOffRequestsModule        — Request lifecycle management
│   ├── TimeOffRequestsController — POST/GET/PATCH/DELETE /time-off-requests/*
│   └── TimeOffRequestsService    — Create, approve, reject, cancel
│
└── HcmIntegrationModule          — HCM communication
    ├── HcmIntegrationController  — POST /hcm/balances/batch (inbound)
    ├── HcmClientService          — HTTP client with circuit breaker
    └── ReconciliationService     — Conflict resolution + batch sync
```

## API Endpoints

### Balances

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/balances/:employeeId` | All balances (accepts UUID or externalId) |
| `GET` | `/balances/:employeeId/:locationId` | Specific balance at location |
| `PUT` | `/balances/sync` | Trigger manual HCM sync |

### Time-Off Requests

| Method | Endpoint | Description |
|--------|----------|-------------|
| `POST` | `/time-off-requests` | Create (validates balance, reserves pendingDays) |
| `GET` | `/time-off-requests/:id` | Get by ID (includes employee + location relations) |
| `GET` | `/time-off-requests?employeeId=X&status=Y` | List with filters |
| `PATCH` | `/time-off-requests/:id/approve` | Approve (dual validation: local + HCM) |
| `PATCH` | `/time-off-requests/:id/reject` | Reject (releases pendingDays) |
| `DELETE` | `/time-off-requests/:id` | Cancel (releases or reverses days) |

### HCM Integration

| Method | Endpoint | Description |
|--------|----------|-------------|
| `POST` | `/hcm/balances/batch` | Receive batch balance sync from HCM |

## Data Model

### Entities

| Entity | Table | Purpose |
|--------|-------|---------|
| `Employee` | `employees` | Synced from HCM, owns balances and requests |
| `Location` | `locations` | Work locations, scoped per employee |
| `TimeOffBalance` | `time_off_balances` | Per-employee per-location balances (composite unique key) |
| `TimeOffRequest` | `time_off_requests` | Full lifecycle: pending -> approved -> synced |
| `SyncLog` | `sync_logs` | Audit trail of all HCM sync operations |

### Balance Fields

| Field | Description |
|-------|-------------|
| `totalDays` | Total entitled days (sourced from HCM) |
| `usedDays` | Days consumed by approved requests |
| `pendingDays` | Days reserved by pending requests |
| `availableDays` | Computed: `totalDays - usedDays - pendingDays` |
| `version` | Optimistic locking column for concurrent write safety |

## Request Lifecycle

```
PENDING --> APPROVED --> SYNCED
   |            |
   v            v
REJECTED    CANCELLED
```

| Transition | Balance Effect |
|------------|---------------|
| Create (PENDING) | `pendingDays += days` |
| Approve | `pendingDays -= days`, `usedDays += days` |
| Reject | `pendingDays -= days` |
| Cancel (PENDING) | `pendingDays -= days` |
| Cancel (APPROVED) | `usedDays -= days` |

## Testing

```bash
npm test                          # Unit tests (8 spec files)
npm run test:e2e                  # E2E tests (22 test cases)
npm run test:cov                  # Coverage report
npx jest path/to/file.spec.ts    # Single file
npm run test:watch                # Watch mode
```

### Unit Test Files

| File | Tests | Scope |
|------|-------|-------|
| `balances.service.spec.ts` | 13 | Balance CRUD, pending/usage lifecycle |
| `balances.controller.spec.ts` | 4 | Controller delegation |
| `time-off-requests.service.spec.ts` | 22 | Request lifecycle, all state transitions |
| `time-off-requests.controller.spec.ts` | 8 | Controller delegation, filter passing |
| `dto-validation.spec.ts` | 17 | DTO field validation (required, types, formats) |
| `hcm-client.service.spec.ts` | 8 | HTTP client, circuit breaker (5 failures, 30s reset) |
| `hcm-integration.controller.spec.ts` | 3 | Batch sync controller |
| `reconciliation.service.spec.ts` | 10 | Conflict resolution, SyncLog audit |

### E2E Test Cases (`test/app.e2e-spec.ts`)

| Category | Tests | Covers |
|----------|-------|--------|
| Request Lifecycle | 3 | Create -> approve -> verify balance changes |
| Rejection & Cancellation | 3 | Reject, cancel pending, cancel approved |
| Balance Operations | 4 | Get all, get specific, 404 scenarios |
| Batch Sync | 4 | Create new, update totalDays, preserve pendingDays, usedDays conflict |
| Validation & Edge Cases | 10 | Insufficient balance, inactive employee, overlapping dates, invalid transitions |
| Concurrency | 1 | Two concurrent requests against same balance |
| List & Query | 2 | Filter by employeeId, filter by status |

## Docker

Multi-stage alpine build with non-root execution:

```dockerfile
# Build:   node:22-alpine, npm ci, nest build, npm prune --production
# Runtime: node:22-alpine, appuser:appgroup (1001), dist/ + node_modules only
```

```bash
docker build -t time-off-service .
docker run -p 3000:3000 -e HCM_BASE_URL=http://host.docker.internal:3001 time-off-service
```

Or use `docker-compose up --build` from the project root (recommended).

## Key Design Decisions

- **Defensive validation:** Never trust HCM blindly; always validate balance locally before approving
- **Circuit breaker:** HCM client opens after 5 consecutive failures, auto-resets after 30s
- **Optimistic locking:** `@VersionColumn` on TimeOffBalance prevents concurrent overdraft
- **Employee resolution:** Balances endpoint accepts both internal UUID and HCM externalId
- **Auto-provisioning:** Batch sync auto-creates Employee/Location placeholder records from HCM data
- **Conflict resolution:** HCM authoritative for `totalDays`, local authoritative for `pendingDays`, higher value wins for `usedDays`
