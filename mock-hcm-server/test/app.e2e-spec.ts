import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';

describe('Mock HCM Server (e2e)', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    // Reset state before each test
    await request(app.getHttpServer())
      .post('/hcm/_test/reset')
      .expect(201);
  });

  // Helper to seed a standard balance
  const seedBalance = (server: any) =>
    request(server)
      .post('/hcm/_test/setup')
      .send({
        balances: [
          { employeeId: 'emp-1', locationId: 'loc-1', totalDays: 20, usedDays: 5 },
        ],
      })
      .expect(201);

  // ── GET /hcm/balances/:employeeId/:locationId ───────────────────────

  describe('GET /hcm/balances/:employeeId/:locationId', () => {
    it('returns balance after setup', async () => {
      await seedBalance(app.getHttpServer());

      const res = await request(app.getHttpServer())
        .get('/hcm/balances/emp-1/loc-1')
        .expect(200);

      expect(res.body).toEqual({
        employeeId: 'emp-1',
        locationId: 'loc-1',
        totalDays: 20,
        usedDays: 5,
      });
    });

    it('returns 404 for non-existent balance', async () => {
      await request(app.getHttpServer())
        .get('/hcm/balances/emp-999/loc-999')
        .expect(404);
    });

    it('returns 500 when chaos mode is on (rate=1.0)', async () => {
      await seedBalance(app.getHttpServer());

      await request(app.getHttpServer())
        .post('/hcm/_test/chaos')
        .send({ enabled: true, rate: 1.0 })
        .expect(201);

      const res = await request(app.getHttpServer())
        .get('/hcm/balances/emp-1/loc-1')
        .expect(500);

      expect(res.body.message).toContain('chaos mode');

      // Disable chaos for subsequent tests
      await request(app.getHttpServer())
        .post('/hcm/_test/chaos')
        .send({ enabled: false })
        .expect(201);
    });
  });

  // ── POST /hcm/time-off ─────────────────────────────────────────────

  describe('POST /hcm/time-off', () => {
    it('successfully files time-off', async () => {
      await seedBalance(app.getHttpServer());

      const res = await request(app.getHttpServer())
        .post('/hcm/time-off')
        .send({
          employeeId: 'emp-1',
          locationId: 'loc-1',
          type: 'vacation',
          startDate: '2026-05-01',
          endDate: '2026-05-03',
          numberOfDays: 3,
        })
        .expect(201);

      expect(res.body.status).toBe('ok');

      // Verify balance was deducted
      const balRes = await request(app.getHttpServer())
        .get('/hcm/balances/emp-1/loc-1')
        .expect(200);

      expect(balRes.body.usedDays).toBe(8); // 5 + 3
    });

    it('returns 400 for insufficient balance', async () => {
      await seedBalance(app.getHttpServer());

      const res = await request(app.getHttpServer())
        .post('/hcm/time-off')
        .send({
          employeeId: 'emp-1',
          locationId: 'loc-1',
          type: 'vacation',
          startDate: '2026-05-01',
          endDate: '2026-05-20',
          numberOfDays: 16, // only 15 available
        })
        .expect(400);

      expect(res.body.message).toContain('Insufficient balance');
    });

    it('returns 400 for invalid dimensions (balance not found)', async () => {
      const res = await request(app.getHttpServer())
        .post('/hcm/time-off')
        .send({
          employeeId: 'emp-999',
          locationId: 'loc-999',
          type: 'vacation',
          startDate: '2026-05-01',
          endDate: '2026-05-03',
          numberOfDays: 2,
        })
        .expect(400);

      expect(res.body.message).toContain('Invalid dimensions');
    });

    it('returns 500 in chaos mode', async () => {
      await seedBalance(app.getHttpServer());

      await request(app.getHttpServer())
        .post('/hcm/_test/chaos')
        .send({ enabled: true, rate: 1.0 })
        .expect(201);

      await request(app.getHttpServer())
        .post('/hcm/time-off')
        .send({
          employeeId: 'emp-1',
          locationId: 'loc-1',
          type: 'vacation',
          startDate: '2026-05-01',
          endDate: '2026-05-03',
          numberOfDays: 2,
        })
        .expect(500);

      await request(app.getHttpServer())
        .post('/hcm/_test/chaos')
        .send({ enabled: false })
        .expect(201);
    });
  });

  // ── POST /hcm/balances/batch ────────────────────────────────────────

  describe('POST /hcm/balances/batch', () => {
    it('bulk loads balances', async () => {
      const res = await request(app.getHttpServer())
        .post('/hcm/balances/batch')
        .send({
          balances: [
            { employeeId: 'emp-1', locationId: 'loc-1', totalDays: 20, usedDays: 0 },
            { employeeId: 'emp-2', locationId: 'loc-1', totalDays: 15, usedDays: 3 },
          ],
        })
        .expect(201);

      expect(res.body.count).toBe(2);

      // Verify both balances exist
      const r1 = await request(app.getHttpServer())
        .get('/hcm/balances/emp-1/loc-1')
        .expect(200);
      expect(r1.body.totalDays).toBe(20);

      const r2 = await request(app.getHttpServer())
        .get('/hcm/balances/emp-2/loc-1')
        .expect(200);
      expect(r2.body.totalDays).toBe(15);
    });

    it('returns count of loaded balances', async () => {
      const res = await request(app.getHttpServer())
        .post('/hcm/balances/batch')
        .send({
          balances: [
            { employeeId: 'emp-1', locationId: 'loc-1', totalDays: 10, usedDays: 0 },
            { employeeId: 'emp-2', locationId: 'loc-2', totalDays: 12, usedDays: 1 },
            { employeeId: 'emp-3', locationId: 'loc-1', totalDays: 8, usedDays: 0 },
          ],
        })
        .expect(201);

      expect(res.body).toEqual({ status: 'ok', count: 3 });
    });
  });

  // ── POST /hcm/_test/setup ──────────────────────────────────────────

  describe('POST /hcm/_test/setup', () => {
    it('seeds balances and resets state', async () => {
      // First seed some data
      await request(app.getHttpServer())
        .post('/hcm/balances/batch')
        .send({
          balances: [
            { employeeId: 'old-emp', locationId: 'loc-1', totalDays: 99, usedDays: 0 },
          ],
        })
        .expect(201);

      // Setup replaces everything
      const res = await request(app.getHttpServer())
        .post('/hcm/_test/setup')
        .send({
          balances: [
            { employeeId: 'emp-1', locationId: 'loc-1', totalDays: 20, usedDays: 5 },
          ],
        })
        .expect(201);

      expect(res.body.status).toBe('ok');

      // Old balance should be gone
      await request(app.getHttpServer())
        .get('/hcm/balances/old-emp/loc-1')
        .expect(404);

      // New balance should be present
      const balRes = await request(app.getHttpServer())
        .get('/hcm/balances/emp-1/loc-1')
        .expect(200);
      expect(balRes.body.totalDays).toBe(20);
    });
  });

  // ── POST /hcm/_test/reset ──────────────────────────────────────────

  describe('POST /hcm/_test/reset', () => {
    it('clears all data', async () => {
      await seedBalance(app.getHttpServer());

      const res = await request(app.getHttpServer())
        .post('/hcm/_test/reset')
        .expect(201);

      expect(res.body.status).toBe('ok');

      await request(app.getHttpServer())
        .get('/hcm/balances/emp-1/loc-1')
        .expect(404);
    });
  });

  // ── POST /hcm/_test/chaos ──────────────────────────────────────────

  describe('POST /hcm/_test/chaos', () => {
    it('enables chaos mode', async () => {
      const res = await request(app.getHttpServer())
        .post('/hcm/_test/chaos')
        .send({ enabled: true, rate: 0.5 })
        .expect(201);

      expect(res.body).toEqual({ status: 'ok', chaosMode: true });
    });

    it('disables chaos mode', async () => {
      await request(app.getHttpServer())
        .post('/hcm/_test/chaos')
        .send({ enabled: true, rate: 1.0 })
        .expect(201);

      const res = await request(app.getHttpServer())
        .post('/hcm/_test/chaos')
        .send({ enabled: false })
        .expect(201);

      expect(res.body).toEqual({ status: 'ok', chaosMode: false });
    });
  });

  // ── POST /hcm/_test/simulate/anniversary ────────────────────────────

  describe('POST /hcm/_test/simulate/anniversary', () => {
    it('adds bonus days', async () => {
      await seedBalance(app.getHttpServer());

      const res = await request(app.getHttpServer())
        .post('/hcm/_test/simulate/anniversary')
        .send({ employeeId: 'emp-1', locationId: 'loc-1', bonusDays: 5 })
        .expect(201);

      expect(res.body.status).toBe('ok');

      const balRes = await request(app.getHttpServer())
        .get('/hcm/balances/emp-1/loc-1')
        .expect(200);

      expect(balRes.body.totalDays).toBe(25); // 20 + 5
      expect(balRes.body.usedDays).toBe(5); // unchanged
    });

    it('returns 404 for non-existent balance', async () => {
      await request(app.getHttpServer())
        .post('/hcm/_test/simulate/anniversary')
        .send({ employeeId: 'emp-999', locationId: 'loc-999', bonusDays: 5 })
        .expect(404);
    });
  });

  // ── POST /hcm/_test/simulate/annual-refresh ─────────────────────────

  describe('POST /hcm/_test/simulate/annual-refresh', () => {
    it('resets balance', async () => {
      await seedBalance(app.getHttpServer());

      const res = await request(app.getHttpServer())
        .post('/hcm/_test/simulate/annual-refresh')
        .send({ employeeId: 'emp-1', locationId: 'loc-1', newTotalDays: 22 })
        .expect(201);

      expect(res.body.status).toBe('ok');

      const balRes = await request(app.getHttpServer())
        .get('/hcm/balances/emp-1/loc-1')
        .expect(200);

      expect(balRes.body.totalDays).toBe(22);
      expect(balRes.body.usedDays).toBe(0);
    });

    it('returns 404 for non-existent balance', async () => {
      await request(app.getHttpServer())
        .post('/hcm/_test/simulate/annual-refresh')
        .send({ employeeId: 'emp-999', locationId: 'loc-999', newTotalDays: 22 })
        .expect(404);
    });
  });
});
