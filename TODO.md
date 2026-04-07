# Time-Off Microservice - Take-Home Assessment

## Deadline: April 8, 2026, 11:16 AM (48h from receipt)

---

## Phase 1: Technical Documentation

- [x] 1.1 Write the TRD (Technical Requirement Document)
  - [x] Define the problem and product context
  - [x] List technical challenges (bidirectional sync, balance consistency, defensive HCM error handling)
  - [x] Design data model (employees, locations, balances, time-off requests)
  - [x] Define REST endpoints (CRUD for requests, balance queries, HCM sync)
  - [x] Define request lifecycle flow (pending -> approved/rejected -> synced)
  - [x] Synchronization strategy (realtime API + batch endpoint)
  - [x] Conflict handling and balance reconciliation
  - [x] Security considerations (authentication, authorization, input validation)
  - [x] Analysis of alternatives considered
  - [x] Architecture and flow diagrams

## Phase 2: Project Setup

- [x] 2.1 Initialize NestJS project with TypeScript (time-off-service/ and mock-hcm-server/)
- [x] 2.2 Configure SQLite with TypeORM (better-sqlite3)
- [x] 2.3 Configure folder structure (modules, controllers, services, entities)
- [x] 2.4 Configure Jest for testing
- [x] 2.5 Configure ESLint and Prettier
- [x] 2.6 Microservice Dockerfile (time-off-service) — multi-stage, node:22-alpine, non-root, healthcheck
- [x] 2.7 Mock HCM Server Dockerfile — multi-stage, node:22-alpine, non-root, healthcheck
- [x] 2.8 docker-compose.yml — both services, internal network, SQLite volume, resource limits
- [x] 2.9 Optimized .dockerignore

## Phase 3: Microservice Implementation

- [x] 3.1 Create database entities/models
  - [x] Employee
  - [x] Location
  - [x] TimeOffBalance (per-employee per-location)
  - [x] TimeOffRequest
  - [x] SyncLog (sync operations audit trail)
- [x] 3.2 Balances Module
  - [x] GET /balances/:employeeId — Get all balances for an employee
  - [x] GET /balances/:employeeId/:locationId — Get specific balance
  - [x] PUT /balances/sync — Trigger manual HCM sync
- [x] 3.3 Time-Off Requests Module
  - [x] POST /time-off-requests — Create request
  - [x] GET /time-off-requests/:id — Get request
  - [x] GET /time-off-requests?employeeId=X — List requests by employee
  - [x] PATCH /time-off-requests/:id/approve — Approve request (manager)
  - [x] PATCH /time-off-requests/:id/reject — Reject request (manager)
  - [x] DELETE /time-off-requests/:id — Cancel request
- [x] 3.4 HCM Integration Module
  - [x] HTTP client service for HCM realtime API
  - [x] Receiver endpoint for batch sync from HCM
  - [x] Balance reconciliation logic
  - [x] Defensive validation (do not blindly trust HCM)
  - [x] Retry logic and error handling (circuit breaker)
- [x] 3.5 Validation and Security
  - [x] Input validation with class-validator
  - [ ] Authentication/authorization guards
  - [ ] Rate limiting
  - [x] Sufficient balance validation before approval
- [x] 3.6 Swagger/OpenAPI
  - [x] Configure @nestjs/swagger on time-off-service (GET /api)
  - [x] Configure @nestjs/swagger on mock-hcm-server (GET /api)
  - [x] Decorate DTOs and controllers with Swagger decorators

## Phase 4: Mock HCM Server

- [x] 4.1 Create HCM mock server
  - [x] GET /hcm/balances/:employeeId/:locationId — Realtime balance
  - [x] POST /hcm/time-off — Register time-off in HCM
  - [x] POST /hcm/balances/batch — Batch balance sync
  - [x] Simulate errors (insufficient balance, invalid dimensions)
  - [x] Simulate independent balance changes (anniversaries, annual refresh)
  - [x] Configurable chaos mode for resilience testing
  - [x] _test/ endpoints for setup/reset/simulation in tests

## Phase 5: Test Suite

- [x] 5.1 Unit Tests
  - [x] Service tests (BalanceService, TimeOffRequestService, HcmService)
  - [x] Validation and DTO tests
  - [x] Reconciliation logic tests
  - [x] Retry/circuit breaker tests against HCM failures
  - [x] SyncLog tests (audit trail records operations correctly)
- [x] 5.2 Integration Tests (e2e)
  - [x] Full flow: create request -> approve -> sync with HCM
  - [x] Rejection and cancellation flow
  - [x] Batch sync from HCM updates balances correctly
  - [x] Conflict: balance changes in HCM between request and approval (e.g. work anniversary bonus)
  - [x] HCM returns error on sync -> rollback/graceful handling
  - [x] Request against insufficient balance
  - [x] Request against invalid dimensions (non-existent employeeId/locationId combination)
  - [x] Concurrency: two simultaneous requests against the same balance
  - [x] HCM unavailable (timeout/network error) -> local defensive validation
  - [x] Batch sync with balances diverging from local -> correct reconciliation
  - [x] Full request lifecycle: draft -> pending -> approved -> synced with HCM
- [x] 5.3 Mock HCM Server Tests
  - [x] Verify mock simulates independent balance changes (anniversaries, annual refresh)
  - [x] Verify chaos mode (random errors, latency)
  - [x] Verify _test/ endpoints for setup/reset
- [x] 5.4 Coverage
  - [x] Configure coverage report with Jest
  - [x] Achieve >80% coverage (86.03% statements, 87.3% lines)
  - [x] Generate coverage evidence for delivery (HTML report in coverage/)

## Phase 6: Delivery

- [x] 6.1 Verify containers start and e2e tests pass against Docker
- [x] 6.2 Write README.md with setup and run instructions (local + Docker)
- [x] 6.3 Verify everything compiles and tests pass
- [x] 6.4 Include test coverage report/evidence in the repo
- [x] 6.5 Create GitHub repository
- [x] 6.6 Generate .zip with the complete project
- [x] 6.7 Submit via Google Form
