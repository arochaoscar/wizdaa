# Architecture Document

## Time-Off Microservice for ExampleHR

**Author:** Oscar Arocha
**Date:** April 2026

---

## 1. System Overview

The Time-Off Microservice manages the lifecycle of employee time-off requests while maintaining balance integrity with an external Human Capital Management (HCM) system. The HCM is the Source of Truth for employment and entitlement data; this service handles local caching, bidirectional synchronization, conflict resolution, and defensive validation.

```
                    ┌──────────────────────────────────────────────┐
                    │              Docker Compose                  │
                    │                                              │
 Employees /        │  ┌────────────────────┐   internal network   │
 Managers           │  │  time-off-service   │◄──────────────────┐ │
     │              │  │  (NestJS :3000)     │                   │ │
     │  REST API    │  │                     │   HTTP            │ │
     └─────────────►│  │  ┌──────────────┐   │───────────┐       │ │
                    │  │  │ SQLite (vol)  │   │           │       │ │
                    │  │  └──────────────┘   │           ▼       │ │
                    │  └────────────────────┘   ┌──────────────┐ │ │
                    │                           │ mock-hcm     │ │ │
                    │                           │ (NestJS :3001)│─┘ │
                    │                           │ (in-memory)  │   │
                    │                           └──────────────┘   │
                    └──────────────────────────────────────────────┘
```

---

## 2. Tech Stack

| Layer            | Technology                       | Purpose                                         |
|------------------|----------------------------------|--------------------------------------------------|
| Runtime          | Node.js 22 (Alpine)              | Lightweight, LTS runtime                         |
| Framework        | NestJS (TypeScript)              | Modular architecture, DI, decorators, Swagger    |
| Database         | SQLite via TypeORM (better-sqlite3) | Embedded, zero-config, portable persistence   |
| HTTP Client      | Axios (`@nestjs/axios`)          | HCM communication with timeout/retry support     |
| Validation       | `class-validator` + `class-transformer` | Declarative DTO validation              |
| API Docs         | `@nestjs/swagger` (OpenAPI 3.0)  | Auto-generated Swagger UI at `/api`              |
| Testing          | Jest + Supertest                 | Unit and E2E testing                             |
| Containerization | Docker (multi-stage, alpine, hardened) | Minimal production images                  |
| Orchestration    | Docker Compose                   | Multi-service local deployment                   |

---

## 3. Project Structure

```
wizdaa/
├── docker-compose.yml           # Orchestrates both services
├── docs/
│   ├── TRD.md                   # Technical Requirement Document
│   └── ARCHITECTURE.md          # This file
│
├── time-off-service/            # Main microservice (:3000)
│   ├── Dockerfile               # Multi-stage build (builder + production)
│   ├── src/
│   │   ├── main.ts              # Bootstrap, Swagger setup, ValidationPipe
│   │   ├── app.module.ts        # Root module: TypeORM, ConfigModule
│   │   │
│   │   ├── entities/            # TypeORM entities (data model)
│   │   │   ├── employee.entity.ts
│   │   │   ├── location.entity.ts
│   │   │   ├── time-off-balance.entity.ts
│   │   │   ├── time-off-request.entity.ts
│   │   │   ├── sync-log.entity.ts
│   │   │   └── index.ts         # Barrel exports
│   │   │
│   │   ├── balances/            # Balance management module
│   │   │   ├── balances.module.ts
│   │   │   ├── balances.controller.ts
│   │   │   ├── balances.service.ts
│   │   │   └── *.spec.ts
│   │   │
│   │   ├── time-off-requests/   # Request lifecycle module
│   │   │   ├── time-off-requests.module.ts
│   │   │   ├── time-off-requests.controller.ts
│   │   │   ├── time-off-requests.service.ts
│   │   │   ├── dto/
│   │   │   │   ├── create-time-off-request.dto.ts
│   │   │   │   └── reject-time-off-request.dto.ts
│   │   │   └── *.spec.ts
│   │   │
│   │   └── hcm-integration/     # HCM communication module
│   │       ├── hcm-integration.module.ts
│   │       ├── hcm-integration.controller.ts
│   │       ├── hcm-client.service.ts       # HTTP client for HCM API
│   │       ├── reconciliation.service.ts   # Conflict resolution engine
│   │       └── *.spec.ts
│   │
│   └── test/
│       └── app.e2e-spec.ts      # End-to-end tests
│
└── mock-hcm-server/             # Mock HCM system (:3001)
    ├── Dockerfile
    └── src/
        ├── main.ts
        ├── app.module.ts
        └── hcm/
            ├── hcm.module.ts
            ├── hcm.controller.ts    # HCM API + test helper endpoints
            ├── hcm.store.ts         # In-memory stateful balance store
            └── hcm.spec.ts
```

---

## 4. Module Architecture

The service follows NestJS's modular architecture pattern. Each module encapsulates a bounded context with its own controller, service, and entity dependencies.

```
┌─────────────────────────────────────────────────────────────────┐
│                         AppModule                               │
│  ConfigModule.forRoot({ isGlobal: true })                       │
│  TypeOrmModule.forRootAsync(...)                                │
│                                                                 │
│  ┌──────────────────┐  ┌─────────────────────────────────────┐  │
│  │  BalancesModule   │  │     TimeOffRequestsModule          │  │
│  │                   │  │                                     │  │
│  │  Controller:      │  │  Controller:                        │  │
│  │   GET /balances/* │  │   POST   /time-off-requests         │  │
│  │   PUT /balances/* │  │   GET    /time-off-requests/*       │  │
│  │                   │  │   PATCH  /time-off-requests/*/...   │  │
│  │  Service:         │  │   DELETE /time-off-requests/*       │  │
│  │   findByEmployee  │  │                                     │  │
│  │   findOne         │  │  Service:                           │  │
│  │   reservePending  │◄─┤   create (validates + reserves)     │  │
│  │   releasePending  │  │   approve (dual validation + sync)  │  │
│  │   confirmUsage    │  │   reject (releases pending)         │  │
│  │   reverseUsage    │  │   cancel (reverses usage)           │  │
│  │                   │  │                                     │  │
│  │  Entities:        │  │  Entities:                          │  │
│  │   TimeOffBalance  │  │   TimeOffRequest                    │  │
│  │   Employee        │  │   Employee                          │  │
│  └──────────────────┘  └───────────────────┬─────────────────┘  │
│                                             │                    │
│  ┌──────────────────────────────────────────┴────────────────┐  │
│  │                  HcmIntegrationModule                      │  │
│  │                                                            │  │
│  │  Controller:                                               │  │
│  │   POST /hcm/balances/batch  (inbound batch sync)           │  │
│  │                                                            │  │
│  │  HcmClientService:              ReconciliationService:     │  │
│  │   getBalance(emp, loc)           reconcileSingle(local,hcm)│  │
│  │   fileTimeOff(request)           processBatchSync(records) │  │
│  │   (HTTP → mock-hcm-server)      ensureEmployee(extId)     │  │
│  │                                  ensureLocation(extId)     │  │
│  │                                                            │  │
│  │  Entities: TimeOffBalance, SyncLog, Employee, Location     │  │
│  └────────────────────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────────────────┘
```

### Module Dependencies

- **TimeOffRequestsModule** imports **BalancesModule** to reserve/release/confirm balance usage during request lifecycle transitions.
- **HcmIntegrationModule** imports **BalancesModule** and manages all communication with the external HCM system.
- **BalancesModule** exports **BalancesService** for use by other modules.

---

## 5. Data Model

### Entity Relationship Diagram

```
┌──────────────┐       ┌──────────────────┐       ┌──────────────┐
│   Employee   │       │  TimeOffBalance  │       │   Location   │
├──────────────┤       ├──────────────────┤       ├──────────────┤
│ id (PK/UUID) │──┐    │ id (PK/UUID)     │   ┌──│ id (PK/UUID) │
│ externalId   │  │    │ employeeId (FK)──│───┘  │ name         │
│ firstName    │  └───►│ locationId (FK)──│──────│ country      │
│ lastName     │       │ totalDays        │       │ timezone     │
│ email        │       │ usedDays         │       └──────────────┘
│ managerId    │       │ pendingDays      │
│ isActive     │       │ availableDays    │  ◄── computed: total - used - pending
└──────┬───────┘       │ lastSyncedAt     │
       │               │ syncSource       │
       │               │ version          │  ◄── optimistic locking
       │               └──────────────────┘
       │                    UNIQUE(employeeId, locationId)
       │
       │        ┌──────────────────────┐        ┌──────────────────────┐
       │        │   TimeOffRequest     │        │      SyncLog         │
       │        ├──────────────────────┤        ├──────────────────────┤
       └───────►│ employeeId (FK)      │        │ id (PK/UUID)         │
                │ id (PK/UUID)         │        │ syncType             │
                │ locationId (FK)      │        │ direction            │
                │ type                 │        │ status               │
                │ startDate            │        │ recordsProcessed     │
                │ endDate              │        │ recordsFailed        │
                │ numberOfDays         │        │ errorDetails         │
                │ status               │        │ triggeredBy          │
                │ reason               │        │ startedAt            │
                │ reviewedBy           │        │ completedAt          │
                │ reviewedAt           │        └──────────────────────┘
                │ hcmSyncStatus        │
                │ hcmSyncError         │
                └──────────────────────┘
```

### Key Design Decisions

| Decision | Rationale |
|----------|-----------|
| Composite key `(employeeId, locationId)` for balances | Domain invariant: entitlements vary by location |
| `availableDays` as stored computed field | Query performance; recomputed on every mutation via `recomputeAvailable()` |
| `pendingDays` tracking | Soft-reserves balance on request creation; prevents concurrent overdraft |
| `@VersionColumn` on TimeOffBalance | Optimistic locking for concurrent write safety (SQLite-compatible) |
| `hcmSyncStatus` on TimeOffRequest | Decouples approval from HCM sync; enables async retry on failure |
| `SyncLog` audit table | Full audit trail of all sync operations for debugging and compliance |

---

## 6. API Surface

### Time-Off Service (`:3000`)

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/balances/:employeeId` | All balances for an employee (supports UUID or externalId) |
| `GET` | `/balances/:employeeId/:locationId` | Specific balance at location |
| `PUT` | `/balances/sync` | Trigger manual sync with HCM |
| `POST` | `/time-off-requests` | Create new request (validates balance) |
| `GET` | `/time-off-requests` | List requests (filter by employeeId, status) |
| `GET` | `/time-off-requests/:id` | Get request by ID |
| `PATCH` | `/time-off-requests/:id/approve` | Approve (dual validation: local + HCM) |
| `PATCH` | `/time-off-requests/:id/reject` | Reject with reason |
| `DELETE` | `/time-off-requests/:id` | Cancel request |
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

Both services expose Swagger UI at `/api` (OpenAPI 3.0).

---

## 7. Request Lifecycle State Machine

```
                 ┌──────────┐
     create      │          │   reject
   ────────────► │ PENDING  │ ──────────► REJECTED (terminal)
                 │          │
                 └────┬─────┘
                      │           cancel
                      │         ──────────► CANCELLED (terminal)
                      │
                      │ approve (local + HCM validation)
                      ▼
                 ┌──────────┐
                 │          │   cancel (+ HCM reversal)
                 │ APPROVED │ ──────────► CANCELLED (terminal)
                 │          │
                 └────┬─────┘
                      │
                      │ HCM sync success
                      ▼
                 ┌──────────┐
                 │  SYNCED  │ (terminal)
                 └──────────┘
```

### Balance Side Effects per Transition

| Transition | `pendingDays` | `usedDays` | `availableDays` |
|------------|---------------|------------|-----------------|
| Create (PENDING) | `+= days` | -- | recomputed |
| Approve | `-= days` | `+= days` | recomputed |
| Reject | `-= days` | -- | recomputed |
| Cancel (from PENDING) | `-= days` | -- | recomputed |
| Cancel (from APPROVED) | -- | `-= days` | recomputed |

---

## 8. Synchronization Architecture

### Data Flow Directions

```
                    Realtime Pull (on approval)
                    ─────────────────────────────────►
                    GET /hcm/balances/:emp/:loc

  ExampleHR                                              HCM
  (time-off-service)                                (mock-hcm-server)

                    Outbound Sync (after approval)
                    ─────────────────────────────────►
                    POST /hcm/time-off

                    Batch Push (HCM-initiated)
                    ◄─────────────────────────────────
                    POST /hcm/balances/batch
```

### Sync Types

| Type | Direction | Trigger | Purpose |
|------|-----------|---------|---------|
| **Realtime** | Pull (outbound call) | On request approval | Fresh balance validation before approving |
| **Batch** | Push (inbound) | HCM-initiated (nightly, events) | Bulk balance updates (anniversaries, refreshes) |
| **Outbound** | Push (outbound call) | After approval | Register approved time-off in HCM |

### Conflict Resolution Rules

| Field | Authority | Rationale |
|-------|-----------|-----------|
| `totalDays` | **HCM wins** | ExampleHR never modifies total allocations |
| `pendingDays` | **Local wins** | HCM has no knowledge of pending requests |
| `usedDays` | **Higher value wins** | Local may have recent approvals not yet synced |

### Batch Sync Processing

During batch sync, the `ReconciliationService`:
1. Auto-creates placeholder `Employee` and `Location` records if they don't exist locally (HCM is source of truth for employee data).
2. Upserts `TimeOffBalance` records with HCM values.
3. Logs the operation to `SyncLog` with processed/failed counts.

---

## 9. Docker Architecture

### Multi-Stage Build

Both services use identical multi-stage Dockerfiles:

```
Stage 1: builder
  - node:22-alpine
  - npm ci (full dependencies)
  - npm run build
  - npm prune --production

Stage 2: production
  - node:22-alpine
  - Non-root user (appuser:appgroup, UID/GID 1001)
  - Copy only dist/ + production node_modules
  - CMD ["node", "dist/main.js"]
```

### Docker Compose Topology

```yaml
services:
  time-off-service:       # :3000 (exposed)
    depends_on:
      mock-hcm-server:
        condition: service_healthy
    environment:
      - NODE_ENV=production
      - TYPEORM_SYNCHRONIZE=true
      - HCM_BASE_URL=http://mock-hcm-server:3001
    volumes:
      - sqlite-data:/app/data    # Persistent SQLite
    resources: 1 CPU, 512MB

  mock-hcm-server:        # :3001 (exposed)
    healthcheck: configured
    environment:
      - NODE_ENV=production
    resources: 0.5 CPU, 256MB

networks:
  internal: bridge         # Service-to-service communication

volumes:
  sqlite-data:             # Named volume for SQLite persistence
```

### Container Security

- Alpine-based images (minimal attack surface)
- Non-root user execution (`appuser:appgroup`)
- Resource limits enforced via `deploy.resources`
- Internal Docker network isolates service-to-service traffic

---

## 10. Defensive Validation Strategy

The HCM's error signals are not guaranteed reliable. The service implements dual-validation:

### On Request Creation

```
Employee ──► Local balance check ──► numberOfDays <= availableDays?
                                        │
                                   YES: status = PENDING
                                   NO:  400 Insufficient balance
```

### On Request Approval

```
Manager ──► Re-check local balance ──► Query HCM realtime ──► Both pass?
                                                                  │
                                                             YES: APPROVED
                                                             NO:  400 Reject
                                                             HCM unreachable:
                                                               Approve with local
                                                               + mark pending_verification
```

### Conflict Scenarios

| Local says | HCM says | Decision |
|------------|----------|----------|
| Sufficient | Sufficient | Approve |
| Sufficient | Insufficient | **Reject** (HCM may have info we don't) |
| Insufficient | Sufficient | **Reject** (local tracks pending requests) |
| Sufficient | Unreachable | Approve if margin > threshold, else reject |

---

## 11. Error Handling & Resilience

| Failure Mode | Strategy |
|-------------|----------|
| HCM timeout (>5s) | Fall back to local balance with `stale: true` flag |
| HCM 5xx error | Exponential backoff retry (1s, 2s, 4s), max 3 attempts |
| HCM 4xx error | No retry; log and return specific error |
| HCM unreachable | Circuit breaker: after 5 consecutive failures, skip HCM for 30s |
| Concurrent balance writes | Optimistic locking via `@VersionColumn`; retry on conflict |
| Sync failure post-approval | `hcmSyncStatus = sync_failed`; queued for retry |

---

## 12. Testing Architecture

**Total: 11 test files, 120+ individual test cases**

```
┌─────────────────────────────────────────────────────────────────────────┐
│                            Test Pyramid                                 │
│                                                                         │
│                 ┌──────────────┐                                        │
│                 │     E2E      │  2 files — Supertest HTTP flows        │
│                 │   (2 apps)   │  Full lifecycle against real DB + mock │
│               ┌─┴──────────────┴─┐                                      │
│               │   Unit Tests      │  9 files — Jest with mocked repos  │
│               │  Services / DTOs  │  Controllers, services, store      │
│               │  Controllers      │                                     │
│               └───────────────────┘                                     │
└─────────────────────────────────────────────────────────────────────────┘
```

### 12.1 Test Files Inventory

| File | Type | Tests | Scope |
|------|------|-------|-------|
| `balances.service.spec.ts` | Unit | 13 | Balance CRUD, pending/usage lifecycle, edge cases |
| `balances.controller.spec.ts` | Unit | 4 | Controller delegation to service |
| `time-off-requests.service.spec.ts` | Unit | 22 | Request lifecycle, validation, state transitions |
| `time-off-requests.controller.spec.ts` | Unit | 8 | Controller delegation, filter passing |
| `dto-validation.spec.ts` | Unit | 17 | DTO field validation (required, types, formats) |
| `hcm-client.service.spec.ts` | Unit | 8 | HTTP client, circuit breaker pattern |
| `hcm-integration.controller.spec.ts` | Unit | 3 | Batch sync controller delegation |
| `reconciliation.service.spec.ts` | Unit | 10 | Conflict resolution, SyncLog audit |
| `hcm.spec.ts` (mock server) | Unit | 16 | HCM store, filing, simulation, chaos |
| `app.e2e-spec.ts` (time-off) | E2E | 22 | Full flows against real SQLite DB |
| `app.e2e-spec.ts` (mock HCM) | E2E | 14 | Mock HCM HTTP endpoints |

### 12.2 Unit Tests — Time-Off Service

#### BalancesService (`balances.service.spec.ts`)

| Test Case | What It Verifies |
|-----------|-----------------|
| return all balances for an existing employee | Happy path query with location relations |
| throw NotFoundException for non-existent employee | 404 when employee UUID not found |
| return empty balances array when employee has no balances | Edge case: employee exists but no allocations |
| return a specific balance | findOne by composite key (employeeId, locationId) |
| throw NotFoundException when balance not found | 404 for invalid composite key |
| return in_progress status | triggerSync returns immediate status |
| increment pendingDays and recompute available | reservePending math: pending += days, available recomputed |
| clamp pendingDays to 0 (never go negative) | releasePending floor at zero |
| move days from pending to used | confirmUsage: pending -= days, used += days |
| clamp pendingDays to 0 if confirming more than pending | confirmUsage edge case |
| decrement usedDays and recompute available | reverseUsage on cancellation |
| clamp usedDays to 0 (never go negative) | reverseUsage floor at zero |

#### TimeOffRequestsService (`time-off-requests.service.spec.ts`)

| Test Case | What It Verifies |
|-----------|-----------------|
| create a time-off request and reserve pending days | Happy path: creates request + calls reservePending |
| throw NotFoundException for non-existent employee | Employee validation |
| throw NotFoundException for inactive employee | Active status check |
| throw NotFoundException for non-existent location | Location validation |
| throw BadRequestException when startDate > endDate | Date range validation |
| throw ConflictException for overlapping requests | Overlap detection with existing pending/approved |
| throw BadRequestException when insufficient balance | availableDays < numberOfDays check |
| calculate business days when numberOfDays not provided | Auto-calculation from date range |
| exclude weekends from business days calculation | Weekend exclusion logic |
| default type to vacation | Default value assignment |
| approve a PENDING request, confirm usage, set hcmSyncStatus | Full approval flow with balance side effects |
| throw ConflictException if request is not PENDING | State transition guard (approve) |
| throw BadRequestException if balance is negative after re-validation | Re-validation on approval |
| reject a PENDING request and release pending days | Rejection flow with balance restoration |
| set empty rejectionReason when none provided | Optional rejection reason |
| throw ConflictException if request is not PENDING (reject) | State transition guard (reject) |
| cancel a PENDING request and release pending days | Cancel from PENDING |
| cancel an APPROVED request and reverse used days | Cancel from APPROVED (reverseUsage) |
| throw ConflictException for REJECTED request | Terminal state guard |
| throw ConflictException for CANCELLED request | Terminal state guard |
| throw ConflictException for SYNCED request | Terminal state guard |

#### DTO Validation (`dto-validation.spec.ts`)

| Test Case | What It Verifies |
|-----------|-----------------|
| pass validation with all required fields | Happy path CreateTimeOffRequestDto |
| pass validation with all fields including optional | All fields populated |
| fail when employeeId is missing | Required field validation |
| fail when employeeId is empty string | Non-empty validation |
| fail when locationId is missing | Required field validation |
| fail when startDate is missing | Required field validation |
| fail when endDate is missing | Required field validation |
| fail when startDate is not a valid date string | Format validation |
| fail when endDate is not a valid date string | Format validation |
| fail when numberOfDays is less than 0.5 | Minimum value validation |
| pass when numberOfDays is exactly 0.5 | Boundary value (half-day) |
| fail when numberOfDays is not a number | Type validation |
| allow optional fields to be omitted | Optional field handling |
| accept ISO 8601 date format | Date format acceptance |
| pass validation with reason provided | RejectTimeOffRequestDto happy path |
| pass validation when reason is omitted | Optional reason |
| fail when reason is not a string | Type validation |

#### HcmClientService (`hcm-client.service.spec.ts`)

| Test Case | What It Verifies |
|-----------|-----------------|
| return balance data on success | HTTP GET success path |
| return null on HTTP failure | Graceful failure handling |
| reset failure counter on success | Circuit breaker recovery |
| return true on success (submitTimeOff) | HTTP POST success path |
| return false on HTTP failure (submitTimeOff) | Graceful failure handling |
| open after 5 consecutive failures | Circuit breaker threshold |
| return null/false when circuit is open | Fast-fail when breaker tripped |
| auto-close circuit after 30 seconds | Circuit breaker auto-recovery timeout |

#### ReconciliationService (`reconciliation.service.spec.ts`)

| Test Case | What It Verifies |
|-----------|-----------------|
| update totalDays from HCM and preserve local pendingDays | HCM authority for totalDays |
| set syncSource to hcm-realtime | Audit trail of sync origin |
| recompute availableDays after reconciliation | available = total - used - pending |
| create new balance when not found | Batch sync creates new records |
| update existing balance totalDays from HCM | Batch sync updates existing |
| keep local usedDays when HCM usedDays <= local | Local authority for higher usedDays |
| update usedDays when HCM > local | Accept HCM when it has more usage |
| create SyncLog with SUCCESS/FAILURE/PARTIAL | Audit log status transitions |
| handle empty batch and create SyncLog | Edge case: empty array |
| include error details in SyncLog when failures occur | Error audit trail |

#### Controllers (`balances.controller.spec.ts`, `time-off-requests.controller.spec.ts`, `hcm-integration.controller.spec.ts`)

15 tests verifying that each controller method correctly delegates to its respective service with the right parameters (thin controller pattern).

### 12.3 Unit Tests — Mock HCM Server

#### HcmStore (`hcm.spec.ts`)

| Test Case | What It Verifies |
|-----------|-----------------|
| setBalance stores correctly | In-memory store write |
| getBalance retrieves by composite key | Store lookup |
| getBalance returns undefined for non-existent | Miss handling |
| getAllBalances returns all stored | Full store dump |
| setBalance overwrites for same key | Upsert behavior |
| fileTimeOff deducts from available balance | usedDays increment on filing |
| fileTimeOff fails with "Insufficient balance" | Overdraft prevention |
| fileTimeOff fails with "Invalid dimensions" | Non-existent balance |
| fileTimeOff records the time-off entry | Audit of filed time-offs |
| fileTimeOff does not deduct when insufficient | No side effects on failure |
| simulateAnniversaryBonus adds bonus days | Anniversary simulation |
| simulateAnnualRefresh resets totalDays and clears usedDays | Yearly refresh simulation |
| shouldFail returns false when chaos disabled | Default chaos off |
| shouldFail deterministic with rate 1.0/0.0 | Chaos mode predictability |
| reset clears all data and disables chaos | Full store reset |

### 12.4 End-to-End Tests — Time-Off Service

`time-off-service/test/app.e2e-spec.ts` — Runs against a real SQLite database with full NestJS bootstrapping via Supertest.

#### Request Lifecycle (3 tests)

| Test Case | Flow |
|-----------|------|
| create request in PENDING status | POST → verify status + pendingDays reserved |
| approve request, move pending to used | PATCH approve → verify usedDays incremented |
| full lifecycle: create → approve → verify | Multi-step with balance verification at each step |

#### Rejection and Cancellation (3 tests)

| Test Case | Flow |
|-----------|------|
| reject and release pendingDays | PATCH reject → verify pendingDays released |
| cancel PENDING request | DELETE → verify pendingDays released |
| cancel APPROVED request and reverse usedDays | DELETE → verify usedDays reversed |

#### Balance Operations (4 tests)

| Test Case | Flow |
|-----------|------|
| return all balances for employee | GET /balances/:emp → array of balances |
| return specific balance by employee+location | GET /balances/:emp/:loc → single balance |
| return 404 for non-existent combination | GET → 404 |
| return 404 for non-existent employee | GET → 404 |

#### Batch Sync (4 tests)

| Test Case | Flow |
|-----------|------|
| create new balances from batch | POST /hcm/balances/batch → new records |
| update totalDays from HCM | Batch with changed total → verify update |
| preserve local pendingDays during sync | Batch doesn't overwrite pending |
| only update usedDays when HCM > local | Conflict resolution rule verified |

#### Validation & Edge Cases (10 tests)

| Test Case | Expected |
|-----------|----------|
| insufficient balance | 400 Bad Request |
| inactive employee | 404 Not Found |
| startDate > endDate | 400 Bad Request |
| overlapping requests | 409 Conflict |
| approve non-PENDING request | 409 Conflict |
| cancel REJECTED request | 409 Conflict |
| non-existent request ID | 404 Not Found |
| non-existent employee | 404 Not Found |
| non-existent location | 404 Not Found |
| missing required fields | 400 Validation error |

#### Concurrency (1 test)

| Test Case | Flow |
|-----------|------|
| second request fails when balance insufficient for both | Two concurrent creates → one succeeds, one gets 400 |

#### List & Query (2 tests)

| Test Case | Flow |
|-----------|------|
| filter by employeeId | GET ?employeeId=X → filtered results |
| filter by status | GET ?status=Y → filtered results |

### 12.5 End-to-End Tests — Mock HCM Server

`mock-hcm-server/test/app.e2e-spec.ts` — Full HTTP endpoint verification of the mock HCM.

| Endpoint | Tests | Coverage |
|----------|-------|----------|
| `GET /hcm/balances/:emp/:loc` | 3 | Success, 404, chaos 500 |
| `POST /hcm/time-off` | 4 | Success, insufficient balance, invalid dimensions, chaos |
| `POST /hcm/balances/batch` | 2 | Bulk load, count verification |
| `POST /hcm/_test/setup` | 1 | Seed + reset |
| `POST /hcm/_test/reset` | 1 | Full data clear |
| `POST /hcm/_test/chaos` | 2 | Enable/disable |
| `POST /hcm/_test/simulate/anniversary` | 2 | Bonus days, 404 |
| `POST /hcm/_test/simulate/annual-refresh` | 2 | Reset balance, 404 |

### 12.6 Coverage Target

| Metric | Target | Critical Paths (100% required) |
|--------|--------|-------------------------------|
| Line coverage | >80% | Reconciliation logic, state transition validation |
| Branch coverage | >80% | Circuit breaker, conflict resolution matrix |

### 12.7 Running Tests

```bash
# Time-Off Service
cd time-off-service
npm test                          # All unit tests
npx jest path/to/file.spec.ts    # Single test file
npm run test:e2e                  # E2E tests
npm run test:cov                  # Coverage report

# Mock HCM Server
cd mock-hcm-server
npm test                          # Unit tests
npm run test:e2e                  # E2E tests
```
