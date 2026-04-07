import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import {
  ReconciliationService,
  BatchBalanceRecord,
} from './reconciliation.service';
import {
  TimeOffBalance,
  SyncLog,
  SyncType,
  SyncDirection,
  SyncStatus,
} from '../entities';
import { HcmBalanceResponse } from './hcm-client.service';

describe('ReconciliationService', () => {
  let service: ReconciliationService;
  let balanceRepo: Record<string, jest.Mock>;
  let syncLogRepo: Record<string, jest.Mock>;

  beforeEach(async () => {
    balanceRepo = {
      findOne: jest.fn(),
      create: jest.fn().mockImplementation((data) => {
        const balance = Object.assign(new TimeOffBalance(), data);
        return balance;
      }),
      save: jest.fn().mockImplementation((entity) => Promise.resolve(entity)),
    };

    syncLogRepo = {
      create: jest.fn().mockImplementation((data) => ({ ...data })),
      save: jest.fn().mockImplementation((entity) => Promise.resolve(entity)),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ReconciliationService,
        { provide: getRepositoryToken(TimeOffBalance), useValue: balanceRepo },
        { provide: getRepositoryToken(SyncLog), useValue: syncLogRepo },
      ],
    }).compile();

    service = module.get<ReconciliationService>(ReconciliationService);
  });

  describe('reconcileSingle', () => {
    it('should update totalDays from HCM and preserve local pendingDays', async () => {
      const local = Object.assign(new TimeOffBalance(), {
        employeeId: 'emp-1',
        locationId: 'loc-1',
        totalDays: 15,
        usedDays: 3,
        pendingDays: 2,
        availableDays: 10,
      });

      const hcm: HcmBalanceResponse = {
        employeeId: 'emp-1',
        locationId: 'loc-1',
        totalDays: 20,
        usedDays: 5,
      };

      const result = await service.reconcileSingle(local, hcm);

      expect(result.totalDays).toBe(20); // from HCM
      expect(result.pendingDays).toBe(2); // preserved local
      expect(result.syncSource).toBe('hcm-realtime');
      expect(result.lastSyncedAt).toBeDefined();
      // recomputeAvailable: 20 - 3 - 2 = 15
      expect(result.availableDays).toBe(15);
      expect(balanceRepo.save).toHaveBeenCalled();
    });

    it('should set syncSource to hcm-realtime', async () => {
      const local = Object.assign(new TimeOffBalance(), {
        totalDays: 10,
        usedDays: 0,
        pendingDays: 0,
        availableDays: 10,
      });

      const hcm: HcmBalanceResponse = {
        employeeId: 'emp-1',
        locationId: 'loc-1',
        totalDays: 12,
        usedDays: 0,
      };

      const result = await service.reconcileSingle(local, hcm);
      expect(result.syncSource).toBe('hcm-realtime');
    });

    it('should recompute availableDays after reconciliation', async () => {
      const local = Object.assign(new TimeOffBalance(), {
        totalDays: 10,
        usedDays: 5,
        pendingDays: 3,
        availableDays: 2,
      });

      const hcm: HcmBalanceResponse = {
        employeeId: 'emp-1',
        locationId: 'loc-1',
        totalDays: 25,
        usedDays: 10,
      };

      const result = await service.reconcileSingle(local, hcm);
      // 25 - 5 - 3 = 17 (local usedDays preserved, not HCM usedDays)
      expect(result.availableDays).toBe(17);
    });
  });

  describe('processBatchSync', () => {
    it('should create new balance when not found', async () => {
      balanceRepo.findOne.mockResolvedValue(null);

      const records: BatchBalanceRecord[] = [
        { employeeId: 'emp-1', locationId: 'loc-1', totalDays: 20, usedDays: 5 },
      ];

      const result = await service.processBatchSync(records);

      expect(result.processed).toBe(1);
      expect(result.failed).toBe(0);
      expect(balanceRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          employeeId: 'emp-1',
          locationId: 'loc-1',
          totalDays: 20,
          usedDays: 5,
          pendingDays: 0,
          syncSource: 'hcm-batch',
        }),
      );
    });

    it('should update existing balance totalDays from HCM', async () => {
      const existing = Object.assign(new TimeOffBalance(), {
        employeeId: 'emp-1',
        locationId: 'loc-1',
        totalDays: 15,
        usedDays: 3,
        pendingDays: 2,
        availableDays: 10,
      });
      balanceRepo.findOne.mockResolvedValue(existing);

      const records: BatchBalanceRecord[] = [
        { employeeId: 'emp-1', locationId: 'loc-1', totalDays: 25, usedDays: 3 },
      ];

      const result = await service.processBatchSync(records);

      expect(result.processed).toBe(1);
      expect(existing.totalDays).toBe(25);
      expect(existing.syncSource).toBe('hcm-batch');
    });

    it('should keep local usedDays when HCM usedDays <= local', async () => {
      const existing = Object.assign(new TimeOffBalance(), {
        employeeId: 'emp-1',
        locationId: 'loc-1',
        totalDays: 20,
        usedDays: 8,
        pendingDays: 0,
        availableDays: 12,
      });
      balanceRepo.findOne.mockResolvedValue(existing);

      const records: BatchBalanceRecord[] = [
        { employeeId: 'emp-1', locationId: 'loc-1', totalDays: 20, usedDays: 5 },
      ];

      await service.processBatchSync(records);

      expect(existing.usedDays).toBe(8); // kept local value
    });

    it('should update usedDays when HCM > local', async () => {
      const existing = Object.assign(new TimeOffBalance(), {
        employeeId: 'emp-1',
        locationId: 'loc-1',
        totalDays: 20,
        usedDays: 3,
        pendingDays: 0,
        availableDays: 17,
      });
      balanceRepo.findOne.mockResolvedValue(existing);

      const records: BatchBalanceRecord[] = [
        { employeeId: 'emp-1', locationId: 'loc-1', totalDays: 20, usedDays: 10 },
      ];

      await service.processBatchSync(records);

      expect(existing.usedDays).toBe(10); // updated from HCM
    });

    it('should create SyncLog with SUCCESS when all processed', async () => {
      balanceRepo.findOne.mockResolvedValue(null);

      const records: BatchBalanceRecord[] = [
        { employeeId: 'emp-1', locationId: 'loc-1', totalDays: 20, usedDays: 5 },
        { employeeId: 'emp-2', locationId: 'loc-1', totalDays: 15, usedDays: 0 },
      ];

      await service.processBatchSync(records);

      expect(syncLogRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          syncType: SyncType.BATCH,
          direction: SyncDirection.INBOUND,
          status: SyncStatus.SUCCESS,
          recordsProcessed: 2,
          recordsFailed: 0,
          triggeredBy: 'hcm-system',
        }),
      );
      expect(syncLogRepo.save).toHaveBeenCalled();
    });

    it('should create SyncLog with FAILURE when all fail', async () => {
      balanceRepo.findOne.mockRejectedValue(new Error('DB error'));

      const records: BatchBalanceRecord[] = [
        { employeeId: 'emp-1', locationId: 'loc-1', totalDays: 20, usedDays: 5 },
      ];

      await service.processBatchSync(records);

      expect(syncLogRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          status: SyncStatus.FAILURE,
          recordsProcessed: 0,
          recordsFailed: 1,
        }),
      );
    });

    it('should create SyncLog with PARTIAL when some fail', async () => {
      // First call succeeds, second fails
      balanceRepo.findOne
        .mockResolvedValueOnce(null) // success
        .mockRejectedValueOnce(new Error('DB error')); // fail

      const records: BatchBalanceRecord[] = [
        { employeeId: 'emp-1', locationId: 'loc-1', totalDays: 20, usedDays: 5 },
        { employeeId: 'emp-2', locationId: 'loc-1', totalDays: 15, usedDays: 0 },
      ];

      const result = await service.processBatchSync(records);

      expect(result.processed).toBe(1);
      expect(result.failed).toBe(1);
      expect(syncLogRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          status: SyncStatus.PARTIAL,
          recordsProcessed: 1,
          recordsFailed: 1,
        }),
      );
    });

    it('should handle empty batch and create SyncLog', async () => {
      const result = await service.processBatchSync([]);

      expect(result.processed).toBe(0);
      expect(result.failed).toBe(0);
      expect(syncLogRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          status: SyncStatus.SUCCESS,
          recordsProcessed: 0,
          recordsFailed: 0,
        }),
      );
    });

    it('should include error details in SyncLog when failures occur', async () => {
      balanceRepo.findOne.mockRejectedValue(new Error('DB connection lost'));

      const records: BatchBalanceRecord[] = [
        { employeeId: 'emp-1', locationId: 'loc-1', totalDays: 20, usedDays: 5 },
      ];

      await service.processBatchSync(records);

      expect(syncLogRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          errorDetails: expect.stringContaining('DB connection lost'),
        }),
      );
    });

    it('should return errors array with details', async () => {
      balanceRepo.findOne.mockRejectedValue(new Error('Timeout'));

      const records: BatchBalanceRecord[] = [
        { employeeId: 'emp-1', locationId: 'loc-1', totalDays: 20, usedDays: 5 },
      ];

      const result = await service.processBatchSync(records);

      expect(result.errors).toHaveLength(1);
      expect(result.errors[0]).toEqual({
        employeeId: 'emp-1',
        locationId: 'loc-1',
        error: 'Timeout',
      });
    });
  });
});
