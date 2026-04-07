import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import * as request from 'supertest';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { getRepositoryToken } from '@nestjs/typeorm';
import {
  Employee,
  Location,
  TimeOffBalance,
  TimeOffRequest,
  SyncLog,
  RequestStatus,
  HcmSyncStatus,
} from '../src/entities';
import { BalancesModule } from '../src/balances/balances.module';
import { TimeOffRequestsModule } from '../src/time-off-requests/time-off-requests.module';
import { HcmIntegrationModule } from '../src/hcm-integration/hcm-integration.module';
import { ConfigModule } from '@nestjs/config';

describe('Time-Off Service (e2e)', () => {
  let app: INestApplication;
  let employeeRepo: Repository<Employee>;
  let locationRepo: Repository<Location>;
  let balanceRepo: Repository<TimeOffBalance>;
  let requestRepo: Repository<TimeOffRequest>;

  // Seed data references
  let activeEmployee: Employee;
  let inactiveEmployee: Employee;
  let locationA: Location;
  let locationB: Location;
  let balanceA: TimeOffBalance;
  let balanceB: TimeOffBalance;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true }),
        TypeOrmModule.forRoot({
          type: 'better-sqlite3',
          database: ':memory:',
          entities: [Employee, Location, TimeOffBalance, TimeOffRequest, SyncLog],
          synchronize: true,
          dropSchema: true,
        }),
        BalancesModule,
        TimeOffRequestsModule,
        HcmIntegrationModule,
      ],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();

    employeeRepo = moduleFixture.get(getRepositoryToken(Employee));
    locationRepo = moduleFixture.get(getRepositoryToken(Location));
    balanceRepo = moduleFixture.get(getRepositoryToken(TimeOffBalance));
    requestRepo = moduleFixture.get(getRepositoryToken(TimeOffRequest));
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    // Clear all data in correct order (requests depend on employees/locations)
    await requestRepo.createQueryBuilder().delete().from(TimeOffRequest).execute();
    await balanceRepo.createQueryBuilder().delete().from(TimeOffBalance).execute();
    await employeeRepo.createQueryBuilder().delete().from(Employee).execute();
    await locationRepo.createQueryBuilder().delete().from(Location).execute();

    // Seed locations
    locationA = await locationRepo.save(
      locationRepo.create({
        name: 'New York Office',
        country: 'US',
        timezone: 'America/New_York',
      }),
    );
    locationB = await locationRepo.save(
      locationRepo.create({
        name: 'London Office',
        country: 'UK',
        timezone: 'Europe/London',
      }),
    );

    // Seed employees
    activeEmployee = await employeeRepo.save(
      employeeRepo.create({
        externalId: 'hcm-emp-001',
        firstName: 'John',
        lastName: 'Doe',
        email: 'john.doe@example.com',
        isActive: true,
      }),
    );
    inactiveEmployee = await employeeRepo.save(
      employeeRepo.create({
        externalId: 'hcm-emp-002',
        firstName: 'Jane',
        lastName: 'Smith',
        email: 'jane.smith@example.com',
        isActive: false,
      }),
    );

    // Seed balances
    const balA = balanceRepo.create({
      employeeId: activeEmployee.id,
      locationId: locationA.id,
      totalDays: 20,
      usedDays: 5,
      pendingDays: 0,
    });
    balA.recomputeAvailable();
    balanceA = await balanceRepo.save(balA);

    const balB = balanceRepo.create({
      employeeId: activeEmployee.id,
      locationId: locationB.id,
      totalDays: 25,
      usedDays: 10,
      pendingDays: 0,
    });
    balB.recomputeAvailable();
    balanceB = await balanceRepo.save(balB);
  });

  // ---------------------------------------------------------------------------
  // 1. Request Lifecycle
  // ---------------------------------------------------------------------------
  describe('Request Lifecycle', () => {
    it('should create a time-off request in PENDING status and reserve pendingDays', async () => {
      const res = await request(app.getHttpServer())
        .post('/time-off-requests')
        .send({
          employeeId: activeEmployee.id,
          locationId: locationA.id,
          startDate: '2026-06-01',
          endDate: '2026-06-05',
          numberOfDays: 5,
          reason: 'Vacation',
        })
        .expect(201);

      expect(res.body.status).toBe(RequestStatus.PENDING);
      expect(res.body.numberOfDays).toBe(5);
      expect(res.body.employeeId).toBe(activeEmployee.id);

      // Verify balance has pendingDays reserved
      const balRes = await request(app.getHttpServer())
        .get(`/balances/${activeEmployee.id}/${locationA.id}`)
        .expect(200);

      expect(balRes.body.pendingDays).toBe(5);
      expect(balRes.body.availableDays).toBe(10); // 20 - 5 used - 5 pending
    });

    it('should approve a PENDING request, move pendingDays to usedDays, and set hcmSyncStatus', async () => {
      // Create request
      const createRes = await request(app.getHttpServer())
        .post('/time-off-requests')
        .send({
          employeeId: activeEmployee.id,
          locationId: locationA.id,
          startDate: '2026-07-01',
          endDate: '2026-07-03',
          numberOfDays: 3,
        })
        .expect(201);

      // Approve
      const approveRes = await request(app.getHttpServer())
        .patch(`/time-off-requests/${createRes.body.id}/approve`)
        .expect(200);

      expect(approveRes.body.status).toBe(RequestStatus.APPROVED);
      expect(approveRes.body.hcmSyncStatus).toBe(HcmSyncStatus.PENDING_SYNC);

      // Verify balance: pendingDays back to 0, usedDays increased by 3
      const balRes = await request(app.getHttpServer())
        .get(`/balances/${activeEmployee.id}/${locationA.id}`)
        .expect(200);

      expect(balRes.body.pendingDays).toBe(0);
      expect(balRes.body.usedDays).toBe(8); // 5 original + 3
      expect(balRes.body.availableDays).toBe(12); // 20 - 8
    });

    it('should complete full lifecycle: create -> approve -> verify balance changes at each step', async () => {
      // Step 1: Create
      const createRes = await request(app.getHttpServer())
        .post('/time-off-requests')
        .send({
          employeeId: activeEmployee.id,
          locationId: locationA.id,
          startDate: '2026-08-10',
          endDate: '2026-08-14',
          numberOfDays: 5,
        })
        .expect(201);

      // Check balance after create
      let balRes = await request(app.getHttpServer())
        .get(`/balances/${activeEmployee.id}/${locationA.id}`)
        .expect(200);

      expect(balRes.body.pendingDays).toBe(5);
      expect(balRes.body.usedDays).toBe(5);
      expect(balRes.body.availableDays).toBe(10); // 20 - 5 - 5

      // Step 2: Approve
      await request(app.getHttpServer())
        .patch(`/time-off-requests/${createRes.body.id}/approve`)
        .expect(200);

      // Check balance after approve
      balRes = await request(app.getHttpServer())
        .get(`/balances/${activeEmployee.id}/${locationA.id}`)
        .expect(200);

      expect(balRes.body.pendingDays).toBe(0);
      expect(balRes.body.usedDays).toBe(10); // 5 + 5
      expect(balRes.body.availableDays).toBe(10); // 20 - 10
    });
  });

  // ---------------------------------------------------------------------------
  // 2. Rejection and Cancellation
  // ---------------------------------------------------------------------------
  describe('Rejection and Cancellation', () => {
    it('should reject a request and release pendingDays', async () => {
      const createRes = await request(app.getHttpServer())
        .post('/time-off-requests')
        .send({
          employeeId: activeEmployee.id,
          locationId: locationA.id,
          startDate: '2026-09-01',
          endDate: '2026-09-03',
          numberOfDays: 3,
        })
        .expect(201);

      // Reject
      const rejectRes = await request(app.getHttpServer())
        .patch(`/time-off-requests/${createRes.body.id}/reject`)
        .send({ reason: 'Team coverage insufficient' })
        .expect(200);

      expect(rejectRes.body.status).toBe(RequestStatus.REJECTED);
      expect(rejectRes.body.rejectionReason).toBe('Team coverage insufficient');

      // Verify pendingDays released
      const balRes = await request(app.getHttpServer())
        .get(`/balances/${activeEmployee.id}/${locationA.id}`)
        .expect(200);

      expect(balRes.body.pendingDays).toBe(0);
      expect(balRes.body.usedDays).toBe(5); // unchanged
      expect(balRes.body.availableDays).toBe(15); // 20 - 5
    });

    it('should cancel a PENDING request and release pendingDays', async () => {
      const createRes = await request(app.getHttpServer())
        .post('/time-off-requests')
        .send({
          employeeId: activeEmployee.id,
          locationId: locationA.id,
          startDate: '2026-10-01',
          endDate: '2026-10-02',
          numberOfDays: 2,
        })
        .expect(201);

      // Cancel
      const cancelRes = await request(app.getHttpServer())
        .delete(`/time-off-requests/${createRes.body.id}`)
        .expect(200);

      expect(cancelRes.body.status).toBe(RequestStatus.CANCELLED);

      // Verify pendingDays released
      const balRes = await request(app.getHttpServer())
        .get(`/balances/${activeEmployee.id}/${locationA.id}`)
        .expect(200);

      expect(balRes.body.pendingDays).toBe(0);
      expect(balRes.body.availableDays).toBe(15);
    });

    it('should cancel an APPROVED request and reverse usedDays', async () => {
      // Create and approve
      const createRes = await request(app.getHttpServer())
        .post('/time-off-requests')
        .send({
          employeeId: activeEmployee.id,
          locationId: locationA.id,
          startDate: '2026-11-01',
          endDate: '2026-11-04',
          numberOfDays: 4,
        })
        .expect(201);

      await request(app.getHttpServer())
        .patch(`/time-off-requests/${createRes.body.id}/approve`)
        .expect(200);

      // Verify usedDays increased
      let balRes = await request(app.getHttpServer())
        .get(`/balances/${activeEmployee.id}/${locationA.id}`)
        .expect(200);
      expect(balRes.body.usedDays).toBe(9); // 5 + 4

      // Cancel the approved request
      const cancelRes = await request(app.getHttpServer())
        .delete(`/time-off-requests/${createRes.body.id}`)
        .expect(200);

      expect(cancelRes.body.status).toBe(RequestStatus.CANCELLED);

      // Verify usedDays reversed
      balRes = await request(app.getHttpServer())
        .get(`/balances/${activeEmployee.id}/${locationA.id}`)
        .expect(200);

      expect(balRes.body.usedDays).toBe(5); // back to original
      expect(balRes.body.availableDays).toBe(15);
    });
  });

  // ---------------------------------------------------------------------------
  // 3. Balance Operations
  // ---------------------------------------------------------------------------
  describe('Balance Operations', () => {
    it('should return all balances for an employee', async () => {
      const res = await request(app.getHttpServer())
        .get(`/balances/${activeEmployee.id}`)
        .expect(200);

      expect(res.body.employeeId).toBe(activeEmployee.id);
      expect(res.body.balances).toHaveLength(2);

      const locIds = res.body.balances.map((b: any) => b.locationId);
      expect(locIds).toContain(locationA.id);
      expect(locIds).toContain(locationB.id);
    });

    it('should return a specific balance by employee+location', async () => {
      const res = await request(app.getHttpServer())
        .get(`/balances/${activeEmployee.id}/${locationA.id}`)
        .expect(200);

      expect(res.body.employeeId).toBe(activeEmployee.id);
      expect(res.body.locationId).toBe(locationA.id);
      expect(res.body.totalDays).toBe(20);
      expect(res.body.usedDays).toBe(5);
      expect(res.body.availableDays).toBe(15);
    });

    it('should return 404 for balance with non-existent employee+location', async () => {
      await request(app.getHttpServer())
        .get(`/balances/${activeEmployee.id}/non-existent-loc`)
        .expect(404);
    });

    it('should return 404 for employee that does not exist', async () => {
      await request(app.getHttpServer())
        .get('/balances/non-existent-emp')
        .expect(404);
    });
  });

  // ---------------------------------------------------------------------------
  // 4. Batch Sync
  // ---------------------------------------------------------------------------
  describe('Batch Sync', () => {
    it('should create new balances from batch sync', async () => {
      // Create a second active employee for this test
      const emp2 = await employeeRepo.save(
        employeeRepo.create({
          externalId: 'hcm-emp-003',
          firstName: 'Bob',
          lastName: 'Brown',
          email: 'bob@example.com',
          isActive: true,
        }),
      );

      const res = await request(app.getHttpServer())
        .post('/hcm/balances/batch')
        .send({
          balances: [
            {
              employeeId: emp2.id,
              locationId: locationA.id,
              totalDays: 15,
              usedDays: 2,
            },
          ],
        });

      expect(res.status).toBe(201);

      expect(res.body.processed).toBe(1);
      expect(res.body.failed).toBe(0);

      // Verify balance was created
      const balance = await balanceRepo.findOne({
        where: { employeeId: emp2.id, locationId: locationA.id },
      });
      expect(balance).toBeDefined();
      expect(balance!.totalDays).toBe(15);
      expect(balance!.usedDays).toBe(2);
      expect(balance!.availableDays).toBe(13);
      expect(balance!.syncSource).toBe('hcm-batch');
    });

    it('should update totalDays from HCM on existing records', async () => {
      const res = await request(app.getHttpServer())
        .post('/hcm/balances/batch')
        .send({
          balances: [
            {
              employeeId: activeEmployee.id,
              locationId: locationA.id,
              totalDays: 25, // HCM says 25 now (was 20)
              usedDays: 3, // HCM usedDays < local (5), so local wins
            },
          ],
        })
        .expect(201);

      expect(res.body.processed).toBe(1);

      // Verify totalDays updated, usedDays kept local value (5 > 3)
      const balance = await balanceRepo.findOne({
        where: { employeeId: activeEmployee.id, locationId: locationA.id },
      });
      expect(balance!.totalDays).toBe(25);
      expect(balance!.usedDays).toBe(5); // local value preserved (higher)
      expect(balance!.availableDays).toBe(20); // 25 - 5 - 0
    });

    it('should preserve local pendingDays during batch sync', async () => {
      // First create a request to generate pendingDays
      await request(app.getHttpServer())
        .post('/time-off-requests')
        .send({
          employeeId: activeEmployee.id,
          locationId: locationA.id,
          startDate: '2026-12-01',
          endDate: '2026-12-03',
          numberOfDays: 3,
        })
        .expect(201);

      // Now batch sync
      await request(app.getHttpServer())
        .post('/hcm/balances/batch')
        .send({
          balances: [
            {
              employeeId: activeEmployee.id,
              locationId: locationA.id,
              totalDays: 22,
              usedDays: 5,
            },
          ],
        })
        .expect(201);

      // Verify pendingDays preserved
      const balance = await balanceRepo.findOne({
        where: { employeeId: activeEmployee.id, locationId: locationA.id },
      });
      expect(balance!.pendingDays).toBe(3); // preserved from local
      expect(balance!.totalDays).toBe(22); // from HCM
      expect(balance!.availableDays).toBe(14); // 22 - 5 - 3
    });

    it('should only update usedDays when HCM value is greater than local', async () => {
      // Local usedDays = 5 for balanceA
      const res = await request(app.getHttpServer())
        .post('/hcm/balances/batch')
        .send({
          balances: [
            {
              employeeId: activeEmployee.id,
              locationId: locationA.id,
              totalDays: 20,
              usedDays: 8, // HCM says 8, local has 5 -> should update to 8
            },
          ],
        })
        .expect(201);

      const balance = await balanceRepo.findOne({
        where: { employeeId: activeEmployee.id, locationId: locationA.id },
      });
      expect(balance!.usedDays).toBe(8); // HCM value accepted (8 > 5)
      expect(balance!.availableDays).toBe(12); // 20 - 8
    });
  });

  // ---------------------------------------------------------------------------
  // 5. Validation & Edge Cases
  // ---------------------------------------------------------------------------
  describe('Validation & Edge Cases', () => {
    it('should return 400 when balance is insufficient', async () => {
      const res = await request(app.getHttpServer())
        .post('/time-off-requests')
        .send({
          employeeId: activeEmployee.id,
          locationId: locationA.id,
          startDate: '2026-06-01',
          endDate: '2026-06-30',
          numberOfDays: 100, // way more than available 15
        })
        .expect(400);

      expect(res.body.message).toContain('Insufficient balance');
    });

    it('should return 404 for inactive employee', async () => {
      // First create a balance for inactive employee so it's the employee check that fails
      const bal = balanceRepo.create({
        employeeId: inactiveEmployee.id,
        locationId: locationA.id,
        totalDays: 20,
        usedDays: 0,
        pendingDays: 0,
      });
      bal.recomputeAvailable();
      await balanceRepo.save(bal);

      await request(app.getHttpServer())
        .post('/time-off-requests')
        .send({
          employeeId: inactiveEmployee.id,
          locationId: locationA.id,
          startDate: '2026-06-01',
          endDate: '2026-06-03',
          numberOfDays: 3,
        })
        .expect(404);
    });

    it('should return 400 when startDate > endDate', async () => {
      await request(app.getHttpServer())
        .post('/time-off-requests')
        .send({
          employeeId: activeEmployee.id,
          locationId: locationA.id,
          startDate: '2026-06-10',
          endDate: '2026-06-05',
          numberOfDays: 3,
        })
        .expect(400);
    });

    it('should return 409 for overlapping requests', async () => {
      // Create first request
      await request(app.getHttpServer())
        .post('/time-off-requests')
        .send({
          employeeId: activeEmployee.id,
          locationId: locationA.id,
          startDate: '2026-06-15',
          endDate: '2026-06-20',
          numberOfDays: 4,
        })
        .expect(201);

      // Create overlapping request
      const res = await request(app.getHttpServer())
        .post('/time-off-requests')
        .send({
          employeeId: activeEmployee.id,
          locationId: locationA.id,
          startDate: '2026-06-18',
          endDate: '2026-06-25',
          numberOfDays: 5,
        })
        .expect(409);

      expect(res.body.message).toContain('Overlapping');
    });

    it('should return 409 when approving a non-PENDING request', async () => {
      // Create and reject a request
      const createRes = await request(app.getHttpServer())
        .post('/time-off-requests')
        .send({
          employeeId: activeEmployee.id,
          locationId: locationA.id,
          startDate: '2026-07-20',
          endDate: '2026-07-22',
          numberOfDays: 3,
        })
        .expect(201);

      await request(app.getHttpServer())
        .patch(`/time-off-requests/${createRes.body.id}/reject`)
        .send({ reason: 'No' })
        .expect(200);

      // Try to approve the rejected request
      await request(app.getHttpServer())
        .patch(`/time-off-requests/${createRes.body.id}/approve`)
        .expect(409);
    });

    it('should return 409 when cancelling a REJECTED request', async () => {
      const createRes = await request(app.getHttpServer())
        .post('/time-off-requests')
        .send({
          employeeId: activeEmployee.id,
          locationId: locationA.id,
          startDate: '2026-08-20',
          endDate: '2026-08-22',
          numberOfDays: 3,
        })
        .expect(201);

      await request(app.getHttpServer())
        .patch(`/time-off-requests/${createRes.body.id}/reject`)
        .send({})
        .expect(200);

      // Try to cancel the rejected request
      await request(app.getHttpServer())
        .delete(`/time-off-requests/${createRes.body.id}`)
        .expect(409);
    });

    it('should return 404 for non-existent request ID', async () => {
      await request(app.getHttpServer())
        .get('/time-off-requests/00000000-0000-0000-0000-000000000000')
        .expect(404);
    });

    it('should return 404 when creating request for non-existent employee', async () => {
      await request(app.getHttpServer())
        .post('/time-off-requests')
        .send({
          employeeId: '00000000-0000-0000-0000-000000000000',
          locationId: locationA.id,
          startDate: '2026-06-01',
          endDate: '2026-06-03',
          numberOfDays: 3,
        })
        .expect(404);
    });

    it('should return 404 when creating request for non-existent location', async () => {
      await request(app.getHttpServer())
        .post('/time-off-requests')
        .send({
          employeeId: activeEmployee.id,
          locationId: '00000000-0000-0000-0000-000000000000',
          startDate: '2026-06-01',
          endDate: '2026-06-03',
          numberOfDays: 3,
        })
        .expect(404);
    });

    it('should reject request with missing required fields (validation pipe)', async () => {
      await request(app.getHttpServer())
        .post('/time-off-requests')
        .send({
          // Missing employeeId, locationId, startDate, endDate
        })
        .expect(400);
    });
  });

  // ---------------------------------------------------------------------------
  // 6. Concurrency
  // ---------------------------------------------------------------------------
  describe('Concurrency', () => {
    it('should fail the second request when balance is insufficient for both', async () => {
      // Balance has 15 available days. Two requests for 10 days each.
      // First should succeed, second should fail.
      const makeRequest = (start: string, end: string) =>
        request(app.getHttpServer())
          .post('/time-off-requests')
          .send({
            employeeId: activeEmployee.id,
            locationId: locationA.id,
            startDate: start,
            endDate: end,
            numberOfDays: 10,
          });

      // Send sequentially to guarantee order (true concurrency with SQLite
      // is serialized anyway due to WAL locking)
      const res1 = await makeRequest('2026-05-01', '2026-05-14');
      expect(res1.status).toBe(201);

      // Second request - only 5 available days left, needs 10
      const res2 = await makeRequest('2026-06-01', '2026-06-14');
      expect(res2.status).toBe(400);
      expect(res2.body.message).toContain('Insufficient balance');
    });
  });

  // ---------------------------------------------------------------------------
  // 7. List & Query
  // ---------------------------------------------------------------------------
  describe('List & Query', () => {
    it('should list requests filtered by employeeId', async () => {
      // Create two requests
      await request(app.getHttpServer())
        .post('/time-off-requests')
        .send({
          employeeId: activeEmployee.id,
          locationId: locationA.id,
          startDate: '2026-05-01',
          endDate: '2026-05-02',
          numberOfDays: 2,
        })
        .expect(201);

      await request(app.getHttpServer())
        .post('/time-off-requests')
        .send({
          employeeId: activeEmployee.id,
          locationId: locationB.id,
          startDate: '2026-05-10',
          endDate: '2026-05-12',
          numberOfDays: 2,
        })
        .expect(201);

      const res = await request(app.getHttpServer())
        .get(`/time-off-requests?employeeId=${activeEmployee.id}`)
        .expect(200);

      expect(res.body).toHaveLength(2);
      expect(res.body[0].employeeId).toBe(activeEmployee.id);
    });

    it('should list requests filtered by status', async () => {
      const createRes = await request(app.getHttpServer())
        .post('/time-off-requests')
        .send({
          employeeId: activeEmployee.id,
          locationId: locationA.id,
          startDate: '2026-05-15',
          endDate: '2026-05-16',
          numberOfDays: 2,
        })
        .expect(201);

      // Approve one
      await request(app.getHttpServer())
        .patch(`/time-off-requests/${createRes.body.id}/approve`)
        .expect(200);

      const pendingRes = await request(app.getHttpServer())
        .get(`/time-off-requests?status=approved`)
        .expect(200);

      expect(pendingRes.body.length).toBeGreaterThanOrEqual(1);
      pendingRes.body.forEach((r: any) => {
        expect(r.status).toBe('approved');
      });
    });
  });
});
