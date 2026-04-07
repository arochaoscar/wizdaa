# Technical Requirement Document (TRD)

## Time-Off Microservice for ExampleHR

**Author:** Oscar Arocha
**Date:** April 2026
**Status:** Draft

---

## Table of Contents

1. [Problem Definition & Context](#1-problem-definition--context)
2. [Technical Challenges](#2-technical-challenges)
3. [Proposed Solution](#3-proposed-solution)
4. [Data Model](#4-data-model)
5. [API Design](#5-api-design)
6. [Request Lifecycle](#6-request-lifecycle)
7. [Synchronization Strategy](#7-synchronization-strategy)
8. [Conflict Resolution & Reconciliation](#8-conflict-resolution--reconciliation)
9. [Defensive Validation](#9-defensive-validation)
10. [Security Considerations](#10-security-considerations)
11. [Error Handling & Resilience](#11-error-handling--resilience)
12. [Architecture Diagrams](#12-architecture-diagrams)
13. [Alternatives Considered](#13-alternatives-considered)
14. [Testing Strategy](#14-testing-strategy)

---

## 1. Problem Definition & Context

### Product Context

ExampleHR provides a module where employees request time off. However, the **Human Capital Management (HCM)** system (e.g., Workday, SAP) remains the **Source of Truth** for employment data, including time-off balances.

The core problem is **dual-system consistency**: when an employee has 10 days of leave and requests 2 days on ExampleHR, the system must ensure the HCM agrees on the balance — and handle cases where the HCM balance changes independently of ExampleHR.

### User Personas

| Persona | Need |
|---------|------|
| **Employee** | See accurate, up-to-date balance. Get instant feedback when submitting a request. |
| **Manager** | Approve/reject requests with confidence that the underlying data is valid and current. |

### Scope

Build a **Time-Off Microservice** that:

- Manages the full lifecycle of time-off requests (create, approve, reject, cancel).
- Maintains a local cache of balances synced with the HCM.
- Handles bidirectional synchronization (pull realtime, receive batch).
- Validates balance sufficiency defensively, not trusting HCM blindly.

### Out of Scope

- UI/Frontend.
- Authentication provider (we assume tokens are issued externally).
- Notification system (email, push).
- Multi-tenancy (single HCM instance assumed).

---

## 2. Technical Challenges

### 2.1 Bidirectional Synchronization

The HCM is the source of truth, but ExampleHR also modifies balances (by approving time-off). Data flows in both directions:

- **ExampleHR → HCM:** When a time-off request is approved, the service must notify the HCM to deduct the balance.
- **HCM → ExampleHR:** The HCM can push batch updates (annual refreshes, anniversary bonuses) or respond to realtime queries.

**Challenge:** Keeping local balances consistent when either system can independently modify them.

### 2.2 Independent Balance Changes

ExampleHR is not the only system that updates balances. The HCM may change balances due to:

- Work anniversaries (bonus days).
- Annual balance refreshes (start of year).
- HR manual adjustments.
- Other integrated systems.

These changes happen without ExampleHR's knowledge until the next sync.

### 2.3 HCM Reliability

The HCM API is not always reliable:

- It may return errors for invalid dimension combinations.
- It may reject time-off filings for insufficient balance.
- **However, these error signals are not guaranteed.** The HCM might accept a filing that should have been rejected.

**Implication:** The service cannot blindly trust an HCM "OK" response. Local defensive validation is required.

### 2.4 Concurrency

Two managers approving time-off requests against the same employee's balance simultaneously could overdraw the balance. The system must handle concurrent writes safely.

### 2.5 Eventual Consistency

Between sync intervals, the local balance cache may be stale. The system must decide when to trust the cache vs. when to query the HCM in realtime.

---

## 3. Proposed Solution

### High-Level Architecture

```
┌─────────────────────────────────────────────────┐
│                  ExampleHR                       │
│  ┌─────────────┐  ┌──────────────────────────┐  │
│  │  Balances    │  │  Time-Off Requests       │  │
│  │  Module      │  │  Module                  │  │
│  │             │  │                          │  │
│  │  - Cache    │  │  - Lifecycle mgmt        │  │
│  │  - Sync     │◄─┤  - Defensive validation  │  │
│  │  - Query    │  │  - Status transitions    │  │
│  └──────┬──────┘  └────────────┬─────────────┘  │
│         │                      │                 │
│  ┌──────┴──────────────────────┴─────────────┐  │
│  │         HCM Integration Module            │  │
│  │  - Realtime API client                    │  │
│  │  - Batch sync receiver                    │  │
│  │  - Reconciliation engine                  │  │
│  │  - Retry logic                            │  │
│  └──────────────────┬────────────────────────┘  │
│                     │                            │
└─────────────────────┼────────────────────────────┘
                      │ HTTP
              ┌───────┴───────┐
              │   HCM System  │
              │ (Source of    │
              │  Truth)       │
              └───────────────┘
```

### Technology Choices

| Component | Choice | Rationale |
|-----------|--------|-----------|
| Framework | NestJS (TypeScript) | Modular architecture, DI, decorators for validation/guards. Required by exercise. |
| Database | SQLite via TypeORM | Lightweight, zero-config, portable. Required by exercise. |
| HTTP Client | Axios (`@nestjs/axios`) | NestJS-native HTTP module with interceptors for retry. |
| Validation | `class-validator` + `class-transformer` | Declarative DTO validation, NestJS-native. |
| Testing | Jest + Supertest | NestJS default. Supertest for e2e HTTP testing. |
| Container | Docker (multi-stage, alpine) | Minimal image, hardened, production-ready. |

---

## 4. Data Model

### Entity Relationship Diagram

```
┌──────────────┐       ┌──────────────────┐       ┌──────────────┐
│   Employee   │       │  TimeOffBalance  │       │   Location   │
├──────────────┤       ├──────────────────┤       ├──────────────┤
│ id (PK)      │──┐    │ id (PK)          │   ┌───│ id (PK)      │
│ externalId   │  │    │ employeeId (FK)  │───┘   │ name         │
│ firstName    │  └────│ locationId (FK)  │       │ country      │
│ lastName     │       │ totalDays        │       │ timezone     │
│ email        │       │ usedDays         │       └──────────────┘
│ managerId    │       │ pendingDays      │
│ isActive     │       │ availableDays    │
│ createdAt    │       │ lastSyncedAt     │
│ updatedAt    │       │ syncSource       │
└──────┬───────┘       │ createdAt        │
       │               │ updatedAt        │
       │               └──────────────────┘
       │
       │        ┌──────────────────────┐
       │        │   TimeOffRequest     │
       │        ├──────────────────────┤
       └────────│ employeeId (FK)      │
                │ id (PK)              │
                │ locationId (FK)      │
                │ type                 │
                │ startDate            │
                │ endDate              │
                │ numberOfDays         │
                │ status               │
                │ reason               │
                │ reviewedBy           │
                │ reviewedAt           │
                │ hcmSyncStatus        │
                │ hcmSyncError         │
                │ createdAt            │
                │ updatedAt            │
                └──────────────────────┘

┌──────────────────────┐
│      SyncLog         │
├──────────────────────┤
│ id (PK)              │
│ syncType             │  ── "realtime" | "batch" | "reconciliation"
│ direction            │  ── "inbound" | "outbound"
│ status               │  ── "success" | "failure" | "partial"
│ recordsProcessed     │
│ recordsFailed        │
│ errorDetails         │
│ startedAt            │
│ completedAt          │
└──────────────────────┘
```

### Key Design Decisions

**Composite key for balances:** `(employeeId, locationId)` — an employee can have different balances at different locations. This is a domain invariant from the exercise.

**`availableDays` as computed field:** `availableDays = totalDays - usedDays - pendingDays`. Stored as a column for query performance but recomputed on every balance-modifying operation to ensure integrity.

**`pendingDays` tracking:** When a request is created (status = `pending`), the requested days are added to `pendingDays`. This "soft-reserves" the balance so concurrent requests against the same balance see the reduced availability. On approval, days move from `pendingDays` to `usedDays`. On rejection/cancellation, `pendingDays` is decremented.

**`hcmSyncStatus` on requests:** Tracks whether the approved request has been successfully synced to the HCM (`pending_sync`, `synced`, `sync_failed`). Allows async retry of failed syncs.

---

## 5. API Design

### 5.1 Balances

#### `GET /balances/:employeeId`
Returns all balances for an employee across locations.

**Response:** `200 OK`
```json
{
  "employeeId": "emp-123",
  "balances": [
    {
      "locationId": "loc-1",
      "locationName": "Santiago",
      "totalDays": 15,
      "usedDays": 3,
      "pendingDays": 2,
      "availableDays": 10,
      "lastSyncedAt": "2026-04-06T10:00:00Z"
    }
  ]
}
```

#### `GET /balances/:employeeId/:locationId`
Returns the specific balance for an employee at a location.

**Response:** `200 OK` — single balance object.
**Error:** `404` if employee or location not found.

#### `PUT /balances/sync`
Triggers a manual sync of all balances from the HCM realtime API.

**Response:** `202 Accepted`
```json
{
  "syncId": "sync-456",
  "status": "in_progress",
  "startedAt": "2026-04-06T10:00:00Z"
}
```

### 5.2 Time-Off Requests

#### `POST /time-off-requests`
Create a new time-off request. Performs local balance validation before accepting.

**Request Body:**
```json
{
  "employeeId": "emp-123",
  "locationId": "loc-1",
  "type": "vacation",
  "startDate": "2026-05-01",
  "endDate": "2026-05-05",
  "reason": "Family trip"
}
```

**Validation (local, defensive):**
1. Employee exists and is active.
2. Location exists.
3. Balance exists for (employeeId, locationId).
4. `numberOfDays <= availableDays` (computed from local cache).
5. Date range is valid (startDate <= endDate, dates in the future).
6. No overlapping approved/pending requests for the same period.

**Response:** `201 Created` — returns the created request with `status: "pending"`.
**Errors:** `400` validation failure, `404` employee/location not found, `409` overlapping request.

#### `GET /time-off-requests/:id`
**Response:** `200 OK` — full request object.

#### `GET /time-off-requests?employeeId=X&status=Y`
List requests filtered by employee and optionally by status.

**Response:** `200 OK` — array of requests.

#### `PATCH /time-off-requests/:id/approve`
Manager approves a request. Triggers the following sequence:

1. Re-validate balance locally (may have changed since creation).
2. Query HCM realtime API for current balance (fresh check).
3. If both local and HCM checks pass: update status to `approved`, move days from `pendingDays` to `usedDays`.
4. Sync the approved time-off to HCM (`POST /hcm/time-off`).
5. If HCM sync fails: mark `hcmSyncStatus = sync_failed` but keep local approval (retry later).

**Response:** `200 OK` — updated request.
**Errors:** `400` insufficient balance, `404` request not found, `409` request not in `pending` status.

#### `PATCH /time-off-requests/:id/reject`
**Request Body:**
```json
{
  "reason": "Team coverage insufficient"
}
```

Releases `pendingDays` back to `availableDays`.

**Response:** `200 OK`.

#### `DELETE /time-off-requests/:id`
Cancel a request. Only allowed if status is `pending` or `approved` (if approved and already synced to HCM, a reversal must be sent).

**Response:** `200 OK`.

### 5.3 HCM Integration (Inbound)

#### `POST /hcm/balances/batch`
Receives a batch update of balances from the HCM. This is the mechanism by which the HCM pushes independent balance changes (anniversaries, annual refreshes) to ExampleHR.

**Request Body:**
```json
{
  "balances": [
    {
      "employeeId": "emp-123",
      "locationId": "loc-1",
      "totalDays": 20,
      "usedDays": 5
    }
  ]
}
```

**Processing:**
1. For each balance record, reconcile with local state (see [Section 8](#8-conflict-resolution--reconciliation)).
2. Log the sync operation in `SyncLog`.
3. Return summary of processed/failed records.

**Response:** `200 OK`
```json
{
  "processed": 150,
  "failed": 2,
  "errors": [
    { "employeeId": "emp-999", "error": "Employee not found" }
  ]
}
```

---

## 6. Request Lifecycle

### State Machine

```
                 ┌──────────┐
     create      │          │   reject
   ────────────► │ PENDING  │ ──────────► REJECTED
                 │          │
                 └────┬─────┘
                      │
                      │ approve (local + HCM validation)
                      ▼
                 ┌──────────┐
                 │          │   cancel (with HCM reversal)
                 │ APPROVED │ ──────────► CANCELLED
                 │          │
                 └────┬─────┘
                      │
                      │ HCM sync success
                      ▼
                 ┌──────────┐
                 │  SYNCED  │
                 └──────────┘
```

### Valid State Transitions

| From | To | Trigger | Side Effects |
|------|----|---------|-------------|
| *(new)* | `PENDING` | Employee creates request | `pendingDays += numberOfDays`, `availableDays` recomputed |
| `PENDING` | `APPROVED` | Manager approves | `pendingDays -= numberOfDays`, `usedDays += numberOfDays`, HCM sync triggered |
| `PENDING` | `REJECTED` | Manager rejects | `pendingDays -= numberOfDays`, `availableDays` recomputed |
| `PENDING` | `CANCELLED` | Employee cancels | `pendingDays -= numberOfDays`, `availableDays` recomputed |
| `APPROVED` | `SYNCED` | HCM sync succeeds | `hcmSyncStatus = synced` |
| `APPROVED` | `CANCELLED` | Employee cancels | `usedDays -= numberOfDays`, HCM reversal sent |

### Invalid Transitions

Any transition not listed above is rejected with `409 Conflict`. A `REJECTED`, `CANCELLED`, or `SYNCED` request is terminal — no further transitions allowed.

---

## 7. Synchronization Strategy

### 7.1 Realtime Sync (Pull)

**When:** On approval, and optionally on balance queries (if `lastSyncedAt` is older than a configurable threshold).

**Flow:**
1. Call `GET /hcm/balances/:employeeId/:locationId`.
2. Compare HCM response with local balance.
3. If discrepancy: reconcile (see Section 8).
4. Update `lastSyncedAt`.

**Timeout:** 5 seconds. On timeout, fall back to local balance (with a warning flag in the response).

### 7.2 Batch Sync (Push from HCM)

**When:** HCM sends a batch update (e.g., nightly, on annual refresh, on anniversary).

**Flow:**
1. Receive `POST /hcm/balances/batch` with the full corpus of balances.
2. For each record:
   - If employee+location exists locally: reconcile.
   - If new: create local balance record.
3. Log in `SyncLog` with counts and errors.

### 7.3 Outbound Sync (Approved Time-Off → HCM)

**When:** After a request is approved.

**Flow:**
1. Call `POST /hcm/time-off` with the approved request details.
2. On success: update `hcmSyncStatus = synced`, mark request as `SYNCED`.
3. On failure: update `hcmSyncStatus = sync_failed`, log error. The request remains `APPROVED` locally. A retry mechanism picks it up.

**Retry policy:** Exponential backoff, max 3 retries. After exhausting retries, the sync failure is logged and requires manual intervention.

---

## 8. Conflict Resolution & Reconciliation

When local and HCM balances diverge, the reconciliation engine applies these rules:

### Decision Matrix

| Scenario | Local State | HCM State | Resolution |
|----------|------------|-----------|------------|
| HCM increased balance | totalDays: 15 | totalDays: 20 | Accept HCM value (anniversary/refresh). Keep local `usedDays` and `pendingDays`. Recompute `availableDays`. |
| HCM decreased balance | totalDays: 15 | totalDays: 12 | Accept HCM value. If `availableDays` goes negative, flag for manual review. Do not auto-cancel approved requests. |
| `usedDays` mismatch | usedDays: 5 | usedDays: 3 | **Local wins** if we have approved requests accounting for the difference. Otherwise, accept HCM and log discrepancy. |
| New balance from HCM | *(none)* | totalDays: 10 | Create new local record. |
| Employee not in HCM | exists locally | *(404)* | Mark employee as inactive. Do not delete data. |

### Guiding Principles

1. **HCM is the authority for `totalDays`** — ExampleHR never modifies total allocations.
2. **ExampleHR is the authority for `pendingDays`** — HCM does not know about pending requests.
3. **`usedDays` requires careful merge** — both systems may have updated it. Local approved-and-synced requests are the arbiter.
4. **Never silently discard data** — log every reconciliation decision in `SyncLog`.

---

## 9. Defensive Validation

The HCM's error signals are not guaranteed. The service implements a **dual-validation** approach:

### On Request Creation

1. **Local check:** `numberOfDays <= availableDays` (using cached balance).
2. If local check fails → reject immediately (fast feedback to employee).
3. If local check passes → accept request as `PENDING`.

### On Request Approval

1. **Local re-check:** Balance may have changed since creation (other approvals, sync updates).
2. **HCM realtime check:** Query HCM for fresh balance. Compare with local.
3. **Both must agree** the balance is sufficient.
4. If HCM is unreachable (timeout/error): approval proceeds with local data only, but `hcmSyncStatus` is marked as `pending_verification`. A follow-up sync verifies.

### Edge Cases

- **HCM says OK but local says insufficient:** Reject. Our local state (which tracks `pendingDays`) is more current for in-flight requests.
- **HCM says insufficient but local says OK:** Reject. HCM may have information we don't (manual HR adjustment).
- **HCM is unreachable:** Approve with local data if the balance margin is > configurable threshold (e.g., requested days < 50% of available). Otherwise, reject with "unable to verify" message.

---

## 10. Security Considerations

### Authentication & Authorization

| Endpoint | Required Role |
|----------|--------------|
| `GET /balances/*` | `employee` (own data) or `manager` |
| `POST /time-off-requests` | `employee` (own request) |
| `GET /time-off-requests` | `employee` (own) or `manager` (team) |
| `PATCH /*/approve`, `PATCH /*/reject` | `manager` (for direct reports only) |
| `DELETE /time-off-requests/:id` | `employee` (own, if pending) or `manager` |
| `POST /hcm/balances/batch` | `hcm-system` (service-to-service auth) |
| `PUT /balances/sync` | `admin` |

### Input Validation

- All DTOs validated with `class-validator` decorators.
- Date ranges validated (no past dates, startDate <= endDate, max range limit).
- Numeric fields validated (non-negative, reasonable bounds).
- String fields trimmed and length-limited.

### Rate Limiting

- Standard endpoints: 100 requests/minute per user.
- HCM batch endpoint: 10 requests/minute (heavy operations).
- Sync trigger: 1 request/minute (prevent abuse).

---

## 11. Error Handling & Resilience

### HCM Communication Failures

| Failure Mode | Strategy |
|-------------|----------|
| HCM timeout (>5s) | Return cached data with `stale: true` flag. Queue re-sync. |
| HCM 5xx error | Retry with exponential backoff (1s, 2s, 4s). Max 3 retries. |
| HCM 4xx error | Do not retry. Log error. Return specific error to caller. |
| HCM unreachable | Circuit breaker pattern. After 5 consecutive failures, stop calling HCM for 30s. Use local data. |

### Database Integrity

- TypeORM transactions for all multi-step operations (approve = update request + update balance + log sync).
- Optimistic locking on `TimeOffBalance` (version column) to prevent concurrent overwrites.

### Audit Trail

Every operation that modifies balances or request status is logged in `SyncLog` with:
- Who triggered it (userId or "hcm-system").
- What changed (before/after values).
- Why (sync type, request ID, etc.).

---

## 12. Architecture Diagrams

### Request Approval Flow

```
Employee        ExampleHR Service              HCM
   │                   │                        │
   │  create request   │                        │
   │──────────────────►│                        │
   │                   │ local balance check    │
   │                   │◄──────────────────     │
   │   201 PENDING     │                        │
   │◄──────────────────│                        │
   │                   │                        │
Manager                │                        │
   │  approve request  │                        │
   │──────────────────►│                        │
   │                   │ re-check local balance │
   │                   │◄──────────────────     │
   │                   │                        │
   │                   │ GET realtime balance   │
   │                   │───────────────────────►│
   │                   │     balance response   │
   │                   │◄───────────────────────│
   │                   │                        │
   │                   │ both checks pass?      │
   │                   │ YES: approve + deduct  │
   │                   │                        │
   │                   │ POST /hcm/time-off     │
   │                   │───────────────────────►│
   │                   │     200 OK             │
   │                   │◄───────────────────────│
   │   200 APPROVED    │                        │
   │◄──────────────────│                        │
```

### Batch Sync Flow

```
HCM                    ExampleHR Service
 │                           │
 │  POST /hcm/balances/batch │
 │──────────────────────────►│
 │                           │ for each balance:
 │                           │   - find local record
 │                           │   - reconcile (Section 8)
 │                           │   - update local DB
 │                           │   - log to SyncLog
 │                           │
 │   200 { processed, failed }│
 │◄──────────────────────────│
```

### Docker Deployment

```
┌─────────────────────────────────────────┐
│            docker-compose               │
│                                         │
│  ┌─────────────────┐  ┌──────────────┐  │
│  │ time-off-service │  │ mock-hcm     │  │
│  │ :3000            │  │ :3001        │  │
│  │                  │──│              │  │
│  │ NestJS + SQLite  │  │ NestJS       │  │
│  └────────┬─────────┘  └──────────────┘  │
│           │                              │
│     ┌─────┴─────┐         internal net   │
│     │  volume   │                        │
│     │ (sqlite)  │                        │
│     └───────────┘                        │
└─────────────────────────────────────────┘
```

---

## 13. Alternatives Considered

### 13.1 Database: PostgreSQL vs SQLite

| Criteria | PostgreSQL | SQLite |
|----------|-----------|--------|
| Concurrency | Row-level locking, excellent for concurrent writes | WAL mode supports concurrent reads, single writer | 
| Setup complexity | Requires separate server/container | Zero-config, embedded |
| Portability | Requires connection config | Single file, easy to ship |
| **Decision** | **Better for production** | **Chosen: exercise requirement, simpler for assessment** |

SQLite is sufficient for this exercise. For production, PostgreSQL would be preferred for its superior concurrency handling. The TypeORM abstraction makes migration straightforward.

### 13.2 Sync Strategy: Event-Driven (Message Queue) vs REST

| Criteria | Message Queue (RabbitMQ/Kafka) | REST (HTTP) |
|----------|-------------------------------|-------------|
| Reliability | At-least-once delivery, dead-letter queues | Requires manual retry logic |
| Decoupling | Producer/consumer independence | Tight coupling (sync calls) |
| Complexity | Additional infrastructure | Simple HTTP calls |
| **Decision** | **Better for production at scale** | **Chosen: simpler, sufficient for exercise scope** |

For a production system with high throughput, an event-driven architecture with a message broker would provide better reliability and decoupling. For this exercise, REST with retry logic is adequate.

### 13.3 Balance Consistency: Optimistic vs Pessimistic Locking

| Criteria | Optimistic Locking | Pessimistic Locking |
|----------|-------------------|-------------------|
| Performance | Better read performance, retries on conflict | Blocks concurrent readers |
| Implementation | Version column, retry on `VersionConflict` | `SELECT FOR UPDATE` |
| SQLite compatibility | Well supported via TypeORM `@VersionColumn` | Limited support in SQLite |
| **Decision** | **Chosen: better fit for read-heavy workload and SQLite** | Rejected |

### 13.4 GraphQL vs REST

| Criteria | GraphQL | REST |
|----------|---------|------|
| Flexibility | Client-driven queries, single endpoint | Fixed endpoints, multiple round trips |
| Caching | Complex (requires client-side cache) | Simple (HTTP caching, ETags) |
| Learning curve | Higher (schema, resolvers, mutations) | Lower, widely understood |
| **Decision** | Viable alternative | **Chosen: simpler, the exercise suggests REST, clearer for assessment review** |

### 13.5 HCM Unreachable: Fail-Closed vs Fail-Open

| Criteria | Fail-Closed (reject all) | Fail-Open (approve with local data) |
|----------|--------------------------|--------------------------------------|
| Safety | No risk of overdraft | Risk of approving against stale data |
| User experience | Frustrating when HCM has intermittent issues | Users can continue working |
| **Decision** | **Hybrid approach chosen** | See Section 9 for details |

We chose a **hybrid approach:** approve with local data only if the margin is large enough (requested days < 50% of locally available balance). Otherwise, fail-closed.

---

## 14. Testing Strategy

### 14.1 Unit Tests

- **BalanceService:** balance CRUD, `availableDays` recomputation, `pendingDays` management.
- **TimeOffRequestService:** lifecycle transitions, validation rules, date logic.
- **HcmService:** HTTP client behavior, retry logic, timeout handling.
- **ReconciliationService:** conflict resolution matrix (all scenarios from Section 8).
- **DTOs:** validation decorators (valid/invalid inputs).

### 14.2 Integration/E2E Tests

| Test Case | Description |
|-----------|-------------|
| Happy path | Create request → approve → sync with HCM |
| Rejection flow | Create request → reject → balance restored |
| Cancellation (pending) | Create → cancel → balance restored |
| Cancellation (approved) | Create → approve → cancel → HCM reversal sent |
| Batch sync | HCM pushes batch → local balances updated correctly |
| Conflict: balance changed | Create request → HCM balance decreases before approval → rejection |
| HCM error on approval | Approve → HCM returns error → `hcmSyncStatus = sync_failed` |
| HCM timeout on approval | Approve → HCM times out → local approval with pending verification |
| Insufficient balance | Create request exceeding available days → 400 error |
| Invalid dimensions | Request for non-existent location → 404 error |
| Concurrent requests | Two approvals against same balance simultaneously → one succeeds, one fails |
| Overlapping dates | Create request overlapping existing approved request → 409 error |
| Reconciliation: HCM increase | Batch sync with increased `totalDays` → `availableDays` increases |
| Reconciliation: HCM decrease | Batch sync with decreased `totalDays` → handle negative `availableDays` |

### 14.3 Mock HCM Server

A standalone NestJS application that simulates the external HCM:

- **Configurable responses:** success, errors, timeouts, balance changes.
- **Stateful:** maintains its own in-memory balance state to simulate realistic sync scenarios.
- **Endpoints:** mirrors the real HCM API surface (realtime balance query, time-off filing, batch push).
- **Chaos mode:** configurable random failures for resilience testing.

### 14.4 Coverage Target

- **>80%** line coverage across the project.
- **100%** coverage on reconciliation logic and state transition validation (critical paths).
