# Mock HCM Server

Standalone NestJS application that simulates an external Human Capital Management (HCM) system for testing the [time-off-service](../time-off-service). Provides stateful, in-memory balance management with configurable failure injection.

**Port:** 3001 | **Swagger UI:** http://localhost:3001/api

## Tech Stack

- **NestJS 11** (TypeScript 5) on Node.js 22
- **In-memory store** (no database -- all state lives in `HcmStore`)
- **@nestjs/swagger** for OpenAPI 3.0 documentation
- **Jest 29** + **Supertest 7** for testing

## Setup

```bash
npm install
```

## Run

```bash
npm run start:dev     # Development (watch mode)
npm run start         # Production
npm run start:debug   # Debug mode (--inspect)
```

## Architecture

```
AppModule
└── HcmModule
    ├── HcmController   — All HTTP endpoints (HCM API + test helpers)
    └── HcmStore        — In-memory stateful balance store
```

The `HcmStore` is a singleton service that maintains:
- **Balances** keyed by `(employeeId, locationId)` -- mimics the real HCM balance database
- **Time-off records** -- tracks filed time-offs for verification
- **Chaos mode** -- configurable failure rate for resilience testing

## API Endpoints

### HCM API (production-like surface)

These endpoints mirror what a real HCM system would expose:

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/hcm/balances/:employeeId/:locationId` | Realtime balance query |
| `POST` | `/hcm/time-off` | File approved time-off (deducts balance) |
| `POST` | `/hcm/balances/batch` | Push batch of balances into HCM store |

#### `GET /hcm/balances/:employeeId/:locationId`

Returns the current balance for an employee at a location.

**200 OK:**
```json
{
  "employeeId": "emp-123",
  "locationId": "loc-1",
  "totalDays": 20,
  "usedDays": 5
}
```
**404:** Balance not found. **500:** Chaos mode active.

#### `POST /hcm/time-off`

Files a time-off entry and deducts from the employee's balance.

**Request:**
```json
{
  "employeeId": "emp-123",
  "locationId": "loc-1",
  "days": 3,
  "startDate": "2026-05-01",
  "endDate": "2026-05-03",
  "type": "vacation"
}
```
**200 OK:** `{ "status": "accepted", "remainingDays": 12 }`
**400:** Insufficient balance or invalid dimensions.

#### `POST /hcm/balances/batch`

Bulk loads balances into the HCM store.

**Request:**
```json
{
  "balances": [
    { "employeeId": "emp-123", "locationId": "loc-1", "totalDays": 20, "usedDays": 5 }
  ]
}
```

### Test Helper Endpoints

These endpoints are for test setup/teardown and simulation:

| Method | Endpoint | Description |
|--------|----------|-------------|
| `POST` | `/hcm/_test/setup` | Reset store and seed balances |
| `POST` | `/hcm/_test/reset` | Clear all data (balances, time-offs, chaos) |
| `POST` | `/hcm/_test/chaos` | Enable/disable random failure injection |
| `POST` | `/hcm/_test/simulate/anniversary` | Add bonus days to an employee's balance |
| `POST` | `/hcm/_test/simulate/annual-refresh` | Reset balance to new yearly allocation |

#### `POST /hcm/_test/setup`

Seeds the store with initial balances. Resets all existing data first.

```json
{
  "balances": [
    { "employeeId": "emp-123", "locationId": "loc-1", "totalDays": 20, "usedDays": 5 },
    { "employeeId": "emp-456", "locationId": "loc-2", "totalDays": 15, "usedDays": 0 }
  ]
}
```

#### `POST /hcm/_test/chaos`

Enables chaos mode to simulate HCM unreliability. When enabled, API endpoints randomly return 500 errors based on the configured failure rate.

```json
{ "enabled": true, "rate": 0.5 }
```
- `rate: 1.0` -- 100% failure (deterministic, useful for testing)
- `rate: 0.5` -- 50% failure (random)
- `rate: 0` or `enabled: false` -- no failures

#### `POST /hcm/_test/simulate/anniversary`

Simulates a work anniversary by adding bonus days to an employee's `totalDays`.

```json
{ "employeeId": "emp-123", "locationId": "loc-1", "bonusDays": 5 }
```

#### `POST /hcm/_test/simulate/annual-refresh`

Simulates a yearly balance refresh -- sets new `totalDays` and resets `usedDays` to 0.

```json
{ "employeeId": "emp-123", "locationId": "loc-1", "newTotalDays": 20 }
```

## Testing

```bash
npm test              # Unit tests (16 test cases)
npm run test:e2e      # E2E tests (14 test cases)
npm run test:cov      # Coverage report
npm run test:watch    # Watch mode
```

### Unit Tests (`src/hcm/hcm.spec.ts`)

| Category | Tests | Scope |
|----------|-------|-------|
| Balance Management | 5 | set/get/overwrite balances, get all |
| Time-Off Filing | 5 | Deduct balance, insufficient balance, invalid dimensions, record entry |
| Simulation | 4 | Anniversary bonus, annual refresh, non-existent balance |
| Chaos Mode | 5 | Enable/disable, deterministic rates (0 and 1.0) |
| Reset | 1 | Clear all balances, time-offs, disable chaos |

### E2E Tests (`test/app.e2e-spec.ts`)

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

## Docker

Multi-stage alpine build with non-root execution:

```dockerfile
# Build:   node:22-alpine, npm ci, nest build, npm prune --production
# Runtime: node:22-alpine, appuser:appgroup (1001), dist/ + node_modules only
```

```bash
docker build -t mock-hcm-server .
docker run -p 3001:3001 mock-hcm-server
```

Or use `docker-compose up --build` from the project root (recommended).

**Note:** All data is in-memory. Restarting the container clears all balances and time-off records. Use `/hcm/_test/setup` to re-seed after restart.

## Design Notes

- **Stateful:** Unlike a typical mock, this server maintains state across requests -- filing time-off actually deducts from the balance, enabling realistic integration tests.
- **No database:** All state lives in the `HcmStore` singleton (in-memory maps). This is intentional -- the mock should be lightweight and disposable.
- **Chaos engineering:** The chaos mode allows testing the time-off-service's resilience to HCM failures (circuit breaker, fallback to local data, retry logic).
- **Simulation endpoints:** Anniversary bonuses and annual refreshes simulate real HCM events that change balances independently of ExampleHR, testing the batch sync and reconciliation logic.
