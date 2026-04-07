# Time-Off Microservice for ExampleHR

Backend microservice for managing employee time-off requests and maintaining balance integrity with an external HCM (Human Capital Management) system.

Built as part of the ExampleHR take-home exercise.

## Tech Stack

| Component | Technology |
|-----------|-----------|
| Runtime | NestJS 11 (TypeScript 5) on Node.js 22 |
| Database | SQLite via TypeORM (better-sqlite3) |
| HTTP Client | Axios (`@nestjs/axios`) |
| Validation | `class-validator` + `class-transformer` |
| API Docs | Swagger / OpenAPI 3.0 (`@nestjs/swagger`) |
| Testing | Jest 29 + Supertest 7 |
| Container | Docker (multi-stage, alpine, non-root) |
| Orchestration | Docker Compose |

## Prerequisites

Before running this project, ensure you have the following installed:

| Tool | Version | Verify | Install |
|------|---------|--------|---------|
| **Node.js** | >= 22.x | `node -v` | [nodejs.org](https://nodejs.org/) or `nvm install 22` |
| **npm** | >= 10.x | `npm -v` | Included with Node.js |
| **Docker** | >= 24.x | `docker -v` | [docker.com](https://docs.docker.com/get-docker/) |
| **Docker Compose** | >= 2.x | `docker compose version` | Included with Docker Desktop |

> **Note:** Docker is only required for the containerized deployment (Option 1). For local development (Option 2), only Node.js and npm are needed.

## Project Structure

```
wizdaa/
├── time-off-service/        # Main microservice (:3000)
│   ├── src/
│   │   ├── balances/        # Balance management module
│   │   ├── time-off-requests/ # Request lifecycle module
│   │   ├── hcm-integration/ # HCM communication module
│   │   └── entities/        # TypeORM entities (data model)
│   ├── test/                # E2E tests
│   └── Dockerfile
│
├── mock-hcm-server/         # Mock HCM server (:3001)
│   ├── src/hcm/             # HCM controller + in-memory store
│   ├── test/                # E2E tests
│   └── Dockerfile
│
├── docker-compose.yml       # Orchestrates both services
│
└── docs/
    ├── TRD.md               # Technical Requirement Document
    ├── ARCHITECTURE.md       # Architecture, data model, sync strategy
    └── HOW_TO_TEST.md        # Testing guide with full test inventory
```

## Installation & Setup

### Option 1: Docker (recommended)

No local dependencies needed beyond Docker.

```bash
# Clone the repository
git clone <repository-url>
cd wizdaa

# Build and start both services
docker-compose up --build
```

Both services start automatically. The `time-off-service` waits for `mock-hcm-server` to pass its healthcheck before starting.

| Service | URL |
|---------|-----|
| Time-Off Service | http://localhost:3000 |
| Time-Off Swagger UI | http://localhost:3000/api |
| Mock HCM Server | http://localhost:3001 |
| Mock HCM Swagger UI | http://localhost:3001/api |

```bash
# Stop services
docker-compose down

# Stop and remove data volume (clean slate)
docker-compose down -v

# View logs
docker-compose logs -f time-off-service
docker-compose logs -f mock-hcm-server
```

### Option 2: Local Development

```bash
# Clone the repository
git clone <repository-url>
cd wizdaa

# Install dependencies for both projects
cd mock-hcm-server && npm install
cd ../time-off-service && npm install
cd ..
```

Start in two terminals (mock HCM must start first):

```bash
# Terminal 1 — Mock HCM Server (start first, required by time-off-service)
cd mock-hcm-server
npm run start:dev    # http://localhost:3001

# Terminal 2 — Time-Off Service
cd time-off-service
npm run start:dev    # http://localhost:3000
```

### Environment Variables

The `time-off-service` reads the following environment variables (all have defaults for local development):

| Variable | Default | Description |
|----------|---------|-------------|
| `NODE_ENV` | `development` | Environment mode (`development` enables DB auto-sync) |
| `DATABASE_PATH` | `./data/timeoff.db` | SQLite database file path |
| `HCM_BASE_URL` | `http://localhost:3001` | Mock HCM server URL |
| `HCM_TIMEOUT` | `5000` | HCM HTTP request timeout (ms) |
| `TYPEORM_SYNCHRONIZE` | -- | Set `true` to force DB schema sync in production mode |

> In Docker, these are configured in `docker-compose.yml`. For local development, the defaults work out of the box.

## Usage Example

Seed test data, sync balances, create and approve a time-off request:

```bash
# 1. Seed HCM with employee balance
curl -X POST http://localhost:3001/hcm/_test/setup \
  -H 'Content-Type: application/json' \
  -d '{"balances":[{"employeeId":"emp-123","locationId":"loc-1","totalDays":20,"usedDays":5}]}'

# 2. Batch sync balances into time-off-service
curl -X POST http://localhost:3000/hcm/balances/batch \
  -H 'Content-Type: application/json' \
  -d '{"balances":[{"employeeId":"emp-123","locationId":"loc-1","totalDays":20,"usedDays":5}]}'

# 3. Check employee balances (use externalId or UUID)
curl http://localhost:3000/balances/emp-123

# 4. Create a time-off request (use the UUIDs from the balance response)
curl -X POST http://localhost:3000/time-off-requests \
  -H 'Content-Type: application/json' \
  -d '{"employeeId":"<UUID>","locationId":"<UUID>","startDate":"2026-05-01","endDate":"2026-05-05","type":"vacation","reason":"Family trip"}'

# 5. Approve the request
curl -X PATCH http://localhost:3000/time-off-requests/<REQUEST_ID>/approve
```

## API Endpoints

### Time-Off Service (`:3000`)

#### Balances

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/balances/:employeeId` | All balances for an employee (UUID or externalId) |
| `GET` | `/balances/:employeeId/:locationId` | Specific balance at location |
| `PUT` | `/balances/sync` | Trigger manual HCM sync |

#### Time-Off Requests

| Method | Endpoint | Description |
|--------|----------|-------------|
| `POST` | `/time-off-requests` | Create request (validates balance) |
| `GET` | `/time-off-requests/:id` | Get request by ID |
| `GET` | `/time-off-requests?employeeId=X&status=Y` | List with filters |
| `PATCH` | `/time-off-requests/:id/approve` | Approve (dual validation: local + HCM) |
| `PATCH` | `/time-off-requests/:id/reject` | Reject with optional reason |
| `DELETE` | `/time-off-requests/:id` | Cancel request |

#### HCM Integration (Inbound)

| Method | Endpoint | Description |
|--------|----------|-------------|
| `POST` | `/hcm/balances/batch` | Receive batch balance sync from HCM |

### Mock HCM Server (`:3001`)

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/hcm/balances/:employeeId/:locationId` | Realtime balance query |
| `POST` | `/hcm/time-off` | File approved time-off |
| `POST` | `/hcm/balances/batch` | Push batch balances |
| `POST` | `/hcm/_test/setup` | Seed test data |
| `POST` | `/hcm/_test/reset` | Reset all data |
| `POST` | `/hcm/_test/chaos` | Toggle random failures |
| `POST` | `/hcm/_test/simulate/anniversary` | Simulate bonus days |
| `POST` | `/hcm/_test/simulate/annual-refresh` | Simulate yearly refresh |

## Testing

The project has **11 test files** with **~149 individual test cases** across unit and E2E layers. For detailed information about each test, how to run them, and how to interpret the results, see **[docs/HOW_TO_TEST.md](docs/HOW_TO_TEST.md)**.

### Quick Commands

```bash
# --- Time-Off Service ---
cd time-off-service
npm test                 # Unit tests (8 files, ~85 tests)
npm run test:e2e         # E2E tests (1 file, ~27 tests)
npm run test:cov         # Coverage report (terminal + HTML)

# --- Mock HCM Server ---
cd mock-hcm-server
npm test                 # Unit tests (1 file, 20 tests)
npm run test:e2e         # E2E tests (1 file, 17 tests)
```

### Test Summary

| Project | Unit Tests | E2E Tests | Total |
|---------|-----------|-----------|-------|
| time-off-service | ~85 (8 files) | ~27 (1 file) | ~112 |
| mock-hcm-server | 20 (1 file) | 17 (1 file) | 37 |
| **Total** | **~105** | **~44** | **~149** |

### What the Tests Cover

| Area | Coverage |
|------|----------|
| Balance CRUD & lifecycle | reserve, release, confirm, reverse days, clamping to zero |
| Request state machine | create, approve, reject, cancel; all valid + invalid transitions |
| DTO validation | Required fields, types, formats, boundary values (17 cases) |
| HCM client resilience | HTTP success/failure, circuit breaker (5 failures, 30s reset) |
| Conflict resolution | HCM vs local reconciliation, SyncLog audit trail |
| Batch sync | Create new, update existing, preserve local pendingDays |
| Concurrency | Two simultaneous requests against same balance |
| Mock HCM store | Balance management, filing, simulation, chaos mode, reset |

### Coverage Report

```bash
cd time-off-service
npm run test:cov

# View HTML report in browser
open coverage/index.html
```

Coverage target: **>80% lines**. Critical paths (reconciliation, state transitions, DTOs) target **100%**.

## Architecture

For full architecture documentation including module diagrams, data model ERD, sync strategy, and Docker topology, see **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)**.

### High-Level Overview

```
┌──────────────────────────────────────────────────────────┐
│                    Docker Compose                         │
│                                                           │
│  ┌─────────────────────┐       ┌───────────────────┐     │
│  │  time-off-service    │ HTTP  │  mock-hcm-server  │     │
│  │  NestJS :3000        │◄─────►│  NestJS :3001     │     │
│  │                      │       │                   │     │
│  │  Modules:            │       │  In-memory store  │     │
│  │  - Balances          │       │  + Chaos mode     │     │
│  │  - TimeOffRequests   │       │  + Simulation     │     │
│  │  - HcmIntegration    │       │                   │     │
│  │                      │       └───────────────────┘     │
│  │  SQLite (volume)     │                                 │
│  └─────────────────────┘          internal network        │
└──────────────────────────────────────────────────────────┘
```

### Key Design Decisions

| Decision | Rationale |
|----------|-----------|
| HCM is Source of Truth for `totalDays` | Batch and realtime sync always accept HCM values for total allocation |
| Local authority for `pendingDays` | HCM doesn't know about in-flight requests in our system |
| Defensive dual-validation on approval | Both local balance and HCM realtime check must pass before approving |
| Circuit breaker on HCM client | Opens after 5 consecutive failures, auto-resets after 30s cooldown |
| Optimistic locking on balances | `@VersionColumn` detects concurrent conflicts, prevents overdraft |
| Auto-provisioning on batch sync | Creates placeholder Employee/Location records from HCM data |
| Audit trail | All sync operations logged in `SyncLog` with status, counts, and error details |

### Request Lifecycle

```
PENDING --> APPROVED --> SYNCED (with HCM)
   |            |
   v            v
REJECTED    CANCELLED
```

Each transition updates balance fields (`pendingDays`, `usedDays`, `availableDays`).

### Data Model

5 TypeORM entities with SQLite persistence:

| Entity | Purpose |
|--------|---------|
| `Employee` | Synced from HCM, identified by internal UUID + HCM externalId |
| `Location` | Work locations (balances are per-employee per-location) |
| `TimeOffBalance` | Composite key `(employeeId, locationId)`, tracks total/used/pending/available days |
| `TimeOffRequest` | Full lifecycle with status, dates, HCM sync status |
| `SyncLog` | Audit trail: sync type, direction, status, processed/failed counts |

## Docker Details

| Property | time-off-service | mock-hcm-server |
|----------|-----------------|-----------------|
| Base image | `node:22-alpine` | `node:22-alpine` |
| Build | Multi-stage (builder + production) | Multi-stage (builder + production) |
| User | `appuser:appgroup` (UID 1001) | `appuser:appgroup` (UID 1001) |
| Port | 3000 | 3001 |
| Healthcheck | `wget /api` every 30s | `wget /api` every 30s |
| Resources | 1 CPU, 512MB | 0.5 CPU, 256MB |
| Persistence | SQLite via named volume | In-memory (stateless) |

## Documentation

| Document | Description |
|----------|-------------|
| [docs/TRD.md](docs/TRD.md) | Technical Requirement Document -- problem definition, challenges, solution design, alternatives analysis |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Architecture -- module design, data model ERD, sync strategy, conflict resolution, Docker topology, full test inventory |
| [docs/HOW_TO_TEST.md](docs/HOW_TO_TEST.md) | Testing guide -- how to run, interpret results, coverage reports, troubleshooting |
| Swagger UI (`/api`) | Interactive API documentation (available on both services when running) |
