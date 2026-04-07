# How to Test

Guia completa para ejecutar, entender e interpretar los tests del proyecto Time-Off Microservice.

---

## Tabla de Contenidos

1. [Prerrequisitos](#1-prerrequisitos)
2. [Resumen de Tests](#2-resumen-de-tests)
3. [Time-Off Service: Unit Tests](#3-time-off-service-unit-tests)
4. [Time-Off Service: E2E Tests](#4-time-off-service-e2e-tests)
5. [Mock HCM Server: Unit Tests](#5-mock-hcm-server-unit-tests)
6. [Mock HCM Server: E2E Tests](#6-mock-hcm-server-e2e-tests)
7. [Coverage Report](#7-coverage-report)
8. [Interpretar los Resultados](#8-interpretar-los-resultados)
9. [Ejecutar un Test Especifico](#9-ejecutar-un-test-especifico)
10. [Tips y Troubleshooting](#10-tips-y-troubleshooting)

---

## 1. Prerrequisitos

```bash
# Instalar dependencias en ambos proyectos
cd time-off-service && npm install
cd ../mock-hcm-server && npm install
```

No se necesita Docker ni servicios externos para ejecutar los tests. Todos los tests usan bases de datos SQLite en memoria y mocks internos.

---

## 2. Resumen de Tests

| Proyecto | Tipo | Archivos | Tests | Comando |
|----------|------|----------|-------|---------|
| time-off-service | Unit | 8 | ~85 | `npm test` |
| time-off-service | E2E | 1 | ~27 | `npm run test:e2e` |
| mock-hcm-server | Unit | 1 | 20 | `npm test` |
| mock-hcm-server | E2E | 1 | 17 | `npm run test:e2e` |
| **Total** | | **11** | **~149** | |

---

## 3. Time-Off Service: Unit Tests

### Ejecutar

```bash
cd time-off-service
npm test
```

### Que ejecuta

Jest busca todos los archivos `*.spec.ts` dentro de `src/`:

| Archivo | Que prueba | Tests |
|---------|-----------|-------|
| `balances/balances.service.spec.ts` | Logica de balances: CRUD, reserva/liberacion de dias, clamping a cero | 13 |
| `balances/balances.controller.spec.ts` | Delegacion del controller al service | 4 |
| `time-off-requests/time-off-requests.service.spec.ts` | Ciclo de vida completo de requests: crear, aprobar, rechazar, cancelar, validaciones | 22 |
| `time-off-requests/time-off-requests.controller.spec.ts` | Delegacion del controller al service, paso de filtros | 8 |
| `time-off-requests/dto/dto-validation.spec.ts` | Validacion de DTOs: campos requeridos, tipos, formatos de fecha, valores minimos | 17 |
| `hcm-integration/hcm-client.service.spec.ts` | Cliente HTTP al HCM, circuit breaker (apertura tras 5 fallos, reset tras 30s) | 8 |
| `hcm-integration/hcm-integration.controller.spec.ts` | Delegacion del batch sync controller | 3 |
| `hcm-integration/reconciliation.service.spec.ts` | Reconciliacion de conflictos, reglas de merge, audit en SyncLog | 10 |

### Salida esperada

```
PASS src/balances/balances.service.spec.ts
PASS src/balances/balances.controller.spec.ts
PASS src/time-off-requests/time-off-requests.service.spec.ts
PASS src/time-off-requests/time-off-requests.controller.spec.ts
PASS src/time-off-requests/dto/dto-validation.spec.ts
PASS src/hcm-integration/hcm-client.service.spec.ts
PASS src/hcm-integration/hcm-integration.controller.spec.ts
PASS src/hcm-integration/reconciliation.service.spec.ts

Test Suites: 8 passed, 8 total
Tests:       85 passed, 85 total
```

### Detalle de cada test suite

#### BalancesService (13 tests)

```
findByEmployee
  ✓ should return all balances for an existing employee
  ✓ should throw NotFoundException for non-existent employee
  ✓ should return empty balances array when employee has no balances
findOne
  ✓ should return a specific balance
  ✓ should throw NotFoundException when balance not found
triggerSync
  ✓ should return in_progress status
reservePending
  ✓ should increment pendingDays and recompute available
  ✓ should throw NotFoundException if balance does not exist
releasePending
  ✓ should decrement pendingDays and recompute available
  ✓ should clamp pendingDays to 0 (never go negative)
confirmUsage
  ✓ should move days from pending to used
  ✓ should clamp pendingDays to 0 if confirming more than pending
reverseUsage
  ✓ should decrement usedDays and recompute available
  ✓ should clamp usedDays to 0 (never go negative)
```

#### TimeOffRequestsService (22 tests)

```
create
  ✓ should create a time-off request and reserve pending days
  ✓ should throw NotFoundException for non-existent employee
  ✓ should throw NotFoundException for inactive employee
  ✓ should throw NotFoundException for non-existent location
  ✓ should throw BadRequestException when startDate > endDate
  ✓ should throw ConflictException for overlapping requests
  ✓ should throw BadRequestException when insufficient balance
  ✓ should calculate business days when numberOfDays not provided
  ✓ should exclude weekends from business days calculation
  ✓ should default type to vacation
approve
  ✓ should approve a PENDING request, confirm usage, and set hcmSyncStatus
  ✓ should throw ConflictException if request is not PENDING
  ✓ should throw BadRequestException if balance is negative after re-validation
reject
  ✓ should reject a PENDING request and release pending days
  ✓ should set empty rejectionReason when none provided
  ✓ should throw ConflictException if request is not PENDING
cancel
  ✓ should cancel a PENDING request and release pending days
  ✓ should cancel an APPROVED request and reverse used days
  ✓ should throw ConflictException for REJECTED request
  ✓ should throw ConflictException for CANCELLED request
  ✓ should throw ConflictException for SYNCED request
```

#### DTO Validation (17 tests)

```
CreateTimeOffRequestDto
  ✓ should pass validation with all required fields
  ✓ should pass validation with all fields including optional
  ✓ should fail when employeeId is missing
  ✓ should fail when employeeId is empty string
  ✓ should fail when locationId is missing
  ✓ should fail when startDate is missing
  ✓ should fail when endDate is missing
  ✓ should fail when startDate is not a valid date string
  ✓ should fail when endDate is not a valid date string
  ✓ should fail when numberOfDays is less than 0.5
  ✓ should pass when numberOfDays is exactly 0.5
  ✓ should fail when numberOfDays is not a number
  ✓ should allow optional fields to be omitted
  ✓ should accept ISO 8601 date format
RejectTimeOffRequestDto
  ✓ should pass validation with reason provided
  ✓ should pass validation when reason is omitted
  ✓ should fail when reason is not a string
```

#### HcmClientService (8 tests)

```
getBalance
  ✓ should return balance data on success
  ✓ should return null on HTTP failure
  ✓ should reset failure counter on success
submitTimeOff
  ✓ should return true on success
  ✓ should return false on HTTP failure
circuit breaker
  ✓ should open after 5 consecutive failures
  ✓ should return null for getBalance when circuit is open
  ✓ should return false for submitTimeOff when circuit is open
  ✓ should auto-close circuit after 30 seconds
  ✓ should keep circuit open before 30 seconds
```

#### ReconciliationService (10 tests)

```
reconcileSingle
  ✓ should update totalDays from HCM and preserve local pendingDays
  ✓ should set syncSource to hcm-realtime
  ✓ should recompute availableDays after reconciliation
processBatchSync
  ✓ should create new balance when not found
  ✓ should update existing balance totalDays from HCM
  ✓ should keep local usedDays when HCM usedDays <= local
  ✓ should update usedDays when HCM > local
  ✓ should create SyncLog with SUCCESS when all processed
  ✓ should create SyncLog with FAILURE when all fail
  ✓ should create SyncLog with PARTIAL when some fail
  ✓ should handle empty batch and create SyncLog
```

---

## 4. Time-Off Service: E2E Tests

### Ejecutar

```bash
cd time-off-service
npm run test:e2e
```

### Que ejecuta

Un unico archivo `test/app.e2e-spec.ts` que levanta la aplicacion NestJS completa con una base de datos SQLite en memoria. Usa **Supertest** para hacer requests HTTP reales contra los endpoints.

### Categorias de tests

#### Request Lifecycle (3 tests)

| Test | Flujo |
|------|-------|
| create request in PENDING status | `POST /time-off-requests` -> verifica status=pending y pendingDays incrementados |
| approve request, move pending to used | `PATCH /approve` -> verifica usedDays incrementados, pendingDays liberados |
| full lifecycle create -> approve -> verify | Multi-step con verificacion de balance en cada paso |

#### Rejection & Cancellation (3 tests)

| Test | Flujo |
|------|-------|
| reject and release pendingDays | `PATCH /reject` -> verifica pendingDays restaurados |
| cancel PENDING request | `DELETE` -> verifica pendingDays restaurados |
| cancel APPROVED request, reverse usedDays | `DELETE` sobre aprobado -> verifica usedDays revertidos |

#### Balance Operations (4 tests)

| Test | Verifica |
|------|----------|
| return all balances for employee | `GET /balances/:emp` retorna array |
| return specific balance | `GET /balances/:emp/:loc` retorna balance unico |
| 404 for non-existent combination | Employee existe pero location no tiene balance |
| 404 for non-existent employee | Employee no existe |

#### Batch Sync (4 tests)

| Test | Verifica |
|------|----------|
| create new balances from batch | `POST /hcm/balances/batch` crea registros nuevos |
| update totalDays from HCM | Batch actualiza totalDays (HCM autoritativo) |
| preserve local pendingDays | Batch no sobreescribe pendingDays locales |
| update usedDays only when HCM > local | Regla de conflicto: valor mayor gana |

#### Validation & Edge Cases (10 tests)

| Test | Respuesta esperada |
|------|-------------------|
| insufficient balance | `400 Bad Request` |
| inactive employee | `404 Not Found` |
| startDate > endDate | `400 Bad Request` |
| overlapping requests | `409 Conflict` |
| approve non-PENDING request | `409 Conflict` |
| cancel REJECTED request | `409 Conflict` |
| non-existent request ID | `404 Not Found` |
| non-existent employee | `404 Not Found` |
| non-existent location | `404 Not Found` |
| missing required fields | `400` (ValidationPipe) |

#### Concurrency (1 test)

| Test | Verifica |
|------|----------|
| second request fails when balance insufficient for both | Dos creates concurrentes -> uno pasa, otro falla con 400 |

#### List & Query (2 tests)

| Test | Verifica |
|------|----------|
| filter by employeeId | `GET ?employeeId=X` retorna solo los del empleado |
| filter by status | `GET ?status=Y` retorna solo los del status |

### Salida esperada

```
Time-Off Service (e2e)
  Request Lifecycle
    ✓ should create a time-off request in PENDING status (xx ms)
    ✓ should approve a PENDING request (xx ms)
    ✓ should complete full lifecycle (xx ms)
  Rejection and Cancellation
    ✓ should reject a request and release pendingDays (xx ms)
    ...
  Batch Sync
    ✓ should create new balances from batch sync (xx ms)
    ...

Test Suites: 1 passed, 1 total
Tests:       27 passed, 27 total
```

---

## 5. Mock HCM Server: Unit Tests

### Ejecutar

```bash
cd mock-hcm-server
npm test
```

### Que ejecuta

Un archivo `src/hcm/hcm.spec.ts` que prueba el `HcmStore` (el almacen en memoria que simula la base de datos del HCM).

### Tests (20)

```
HcmStore
  Balance Management
    ✓ setBalance stores a balance correctly
    ✓ getBalance retrieves by employeeId+locationId
    ✓ getBalance returns undefined for non-existent balance
    ✓ getAllBalances returns all stored balances
    ✓ setBalance overwrites existing balance for same key
  Time-Off Filing
    ✓ fileTimeOff deducts from available balance (increments usedDays)
    ✓ fileTimeOff fails with "Insufficient balance" when not enough days
    ✓ fileTimeOff fails with "Invalid dimensions" when balance not found
    ✓ fileTimeOff records the time-off entry
    ✓ fileTimeOff does not deduct when insufficient balance
  Simulation
    ✓ simulateAnniversaryBonus adds bonus days to totalDays
    ✓ simulateAnniversaryBonus returns false for non-existent balance
    ✓ simulateAnnualRefresh resets totalDays and clears usedDays
    ✓ simulateAnnualRefresh returns false for non-existent balance
  Chaos Mode
    ✓ shouldFail returns false when chaos disabled
    ✓ setChaosMode enables chaos
    ✓ setChaosMode disables chaos
    ✓ shouldFail returns true deterministically when rate is 1.0
    ✓ shouldFail returns false deterministically when rate is 0
  Reset
    ✓ reset clears all balances, time-offs, and disables chaos

Test Suites: 1 passed, 1 total
Tests:       20 passed, 20 total
```

---

## 6. Mock HCM Server: E2E Tests

### Ejecutar

```bash
cd mock-hcm-server
npm run test:e2e
```

### Que ejecuta

Archivo `test/app.e2e-spec.ts` que levanta el mock HCM server completo y prueba cada endpoint HTTP.

### Tests (17)

```
Mock HCM Server (e2e)
  GET /hcm/balances/:employeeId/:locationId
    ✓ returns balance after setup
    ✓ returns 404 for non-existent balance
    ✓ returns 500 when chaos mode is on (rate=1.0)
  POST /hcm/time-off
    ✓ successfully files time-off
    ✓ returns 400 for insufficient balance
    ✓ returns 400 for invalid dimensions (balance not found)
    ✓ returns 500 in chaos mode
  POST /hcm/balances/batch
    ✓ bulk loads balances
    ✓ returns count of loaded balances
  POST /hcm/_test/setup
    ✓ seeds balances and resets state
  POST /hcm/_test/reset
    ✓ clears all data
  POST /hcm/_test/chaos
    ✓ enables chaos mode
    ✓ disables chaos mode
  POST /hcm/_test/simulate/anniversary
    ✓ adds bonus days
    ✓ returns 404 for non-existent balance
  POST /hcm/_test/simulate/annual-refresh
    ✓ resets balance
    ✓ returns 404 for non-existent balance

Test Suites: 1 passed, 1 total
Tests:       17 passed, 17 total
```

---

## 7. Coverage Report

### Generar

```bash
cd time-off-service
npm run test:cov
```

### Donde ver los resultados

El reporte se genera en dos formatos:

#### 1. Terminal (texto)

Aparece directamente en la consola al finalizar:

```
------------------------------------|---------|----------|---------|---------|
File                                | % Stmts | % Branch | % Funcs | % Lines |
------------------------------------|---------|----------|---------|---------|
All files                           |   76.88 |    76.19 |   69.44 |   76.99 |
 src/balances                       |   87.30 |      100 |     100 |   89.47 |
  balances.controller.ts            |     100 |      100 |     100 |     100 |
  balances.service.ts               |     100 |      100 |     100 |     100 |
 src/entities                       |   92.53 |      100 |      50 |   94.54 |
 src/hcm-integration                |   51.63 |    31.25 |      50 |   49.55 |
  hcm-client.service.ts             |     100 |      100 |     100 |     100 |
  reconciliation.service.ts         |   13.46 |        0 |       0 |      10 |
 src/time-off-requests              |   91.74 |      100 |     100 |      93 |
  time-off-requests.service.ts      |     100 |      100 |     100 |     100 |
 src/time-off-requests/dto          |     100 |      100 |     100 |     100 |
------------------------------------|---------|----------|---------|---------|
```

#### 2. HTML (visual, interactivo)

Abrir en el navegador:

```bash
open time-off-service/coverage/index.html
```

El reporte HTML permite:
- Ver cobertura por archivo y por linea
- Hacer click en un archivo para ver exactamente que lineas estan cubiertas (verde) y cuales no (rojo)
- Ordenar por columna (statements, branches, functions, lines)

### Interpretar las columnas

| Columna | Significado |
|---------|------------|
| **% Stmts** | Porcentaje de sentencias ejecutadas |
| **% Branch** | Porcentaje de ramas condicionales (if/else, ternarios) cubiertas |
| **% Funcs** | Porcentaje de funciones que fueron invocadas al menos una vez |
| **% Lines** | Porcentaje de lineas de codigo ejecutadas |
| **Uncovered Line #s** | Numeros de linea no cubiertas (para saber que falta) |

### Target de cobertura

| Metrica | Objetivo | Paths criticos (100%) |
|---------|----------|----------------------|
| Lines | >80% | Reconciliation, state transitions, DTOs |
| Branches | >80% | Circuit breaker, conflict resolution |

---

## 8. Interpretar los Resultados

### Resultado exitoso

```
Test Suites: 8 passed, 8 total       <-- Todos los archivos de test pasaron
Tests:       85 passed, 85 total      <-- Todos los tests individuales pasaron
Snapshots:   0 total                  <-- No hay snapshot tests
Time:        3.2 s                    <-- Tiempo total de ejecucion
```

### Resultado con fallos

```
Test Suites: 1 failed, 7 passed, 8 total   <-- 1 archivo tiene fallos
Tests:       3 failed, 82 passed, 85 total  <-- 3 tests especificos fallaron
```

Cuando un test falla, Jest muestra:

```
● TimeOffRequestsService › create › should throw BadRequestException when insufficient balance

    expect(received).rejects.toThrow(expected)

    Expected: BadRequestException
    Received: function did not throw

      45 |     it('should throw BadRequestException when insufficient balance', async () => {
    > 46 |       await expect(service.create(dto)).rejects.toThrow(BadRequestException);
         |                                                 ^
      47 |     });

      at Object.<anonymous> (src/time-off-requests/time-off-requests.service.spec.ts:46:49)
```

Como leer este error:

| Parte | Significado |
|-------|------------|
| `● TimeOffRequestsService › create › ...` | Ruta completa del test que fallo (describe > describe > it) |
| `Expected: BadRequestException` | Lo que el test esperaba que pasara |
| `Received: function did not throw` | Lo que realmente paso |
| `> 46 |` | Linea exacta del test donde ocurrio el fallo |
| `at Object.<anonymous> (src/.../spec.ts:46:49)` | Archivo y linea para ir directamente al codigo |

### Estados posibles de un test

| Icono | Estado | Significado |
|-------|--------|------------|
| `✓` (verde) | PASS | El test paso correctamente |
| `✕` (rojo) | FAIL | El test fallo — hay un bug o el test esta desactualizado |
| `○` (gris) | SKIP | El test fue saltado (`it.skip` o `xit`) |
| `⊘` (gris) | TODO | El test esta marcado como pendiente (`it.todo`) |

---

## 9. Ejecutar un Test Especifico

### Un archivo especifico

```bash
cd time-off-service

# Por nombre de archivo
npx jest balances.service.spec.ts

# Por path completo
npx jest src/balances/balances.service.spec.ts

# Solo E2E
npm run test:e2e
```

### Un test especifico dentro de un archivo

```bash
# Filtrar por nombre del test (patron regex)
npx jest --testNamePattern="should approve a PENDING request"

# Combinar archivo + nombre
npx jest balances.service.spec.ts --testNamePattern="findByEmployee"
```

### Watch mode (re-ejecuta al guardar)

```bash
# Todos los tests en watch mode
npm run test:watch

# Solo un archivo en watch
npx jest --watch balances.service.spec.ts
```

### Verbose mode (ver cada test individual)

```bash
npx jest --verbose
```

Muestra cada `describe` e `it` con su resultado en vez del resumen compacto.

---

## 10. Tips y Troubleshooting

### Los tests no encuentran modulos

```bash
# Limpiar y reinstalar
rm -rf node_modules
npm install
```

### Los E2E tests fallan con errores de DB

Los E2E tests usan SQLite en memoria (`':memory:'`). Si ves errores de "table not found", verifica que el `jest-e2e.json` esta configurado correctamente:

```bash
cat test/jest-e2e.json
```

### Ejecutar tests con mas detalle en errores

```bash
# Verbose + mostrar console.log
npx jest --verbose --no-silent

# Con trace completo de errores
npx jest --verbose --detectOpenHandles
```

### Ejecutar todos los tests de ambos proyectos

```bash
# Desde la raiz del proyecto
cd time-off-service && npm test && npm run test:e2e && cd ../mock-hcm-server && npm test && npm run test:e2e
```

### Los tests tardan mucho

```bash
# Ejecutar en paralelo (default) con limite de workers
npx jest --maxWorkers=4

# Ejecutar en serie (util para debugging)
npx jest --runInBand
```

### Ver que tests existen sin ejecutarlos

```bash
npx jest --listTests
```

### Generar coverage solo de un archivo

```bash
npx jest --coverage --collectCoverageFrom="src/balances/balances.service.ts" balances.service.spec.ts
```
