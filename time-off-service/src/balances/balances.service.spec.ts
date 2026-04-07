import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { NotFoundException } from '@nestjs/common';
import { Repository } from 'typeorm';
import { BalancesService } from './balances.service';
import { TimeOffBalance, Employee } from '../entities';

describe('BalancesService', () => {
  let service: BalancesService;
  let balanceRepo: Record<string, jest.Mock>;
  let employeeRepo: Record<string, jest.Mock>;

  const mockEmployee: Partial<Employee> = {
    id: 'emp-1',
    firstName: 'John',
    lastName: 'Doe',
    email: 'john@example.com',
    isActive: true,
  };

  const mockBalance = (): TimeOffBalance => {
    const b = new TimeOffBalance();
    Object.assign(b, {
      id: 'bal-1',
      employeeId: 'emp-1',
      locationId: 'loc-1',
      totalDays: 20,
      usedDays: 5,
      pendingDays: 2,
      availableDays: 13,
      location: { id: 'loc-1', name: 'New York' },
      lastSyncedAt: null,
      syncSource: null,
      version: 1,
    });
    return b;
  };

  beforeEach(async () => {
    balanceRepo = {
      find: jest.fn(),
      findOne: jest.fn(),
      save: jest.fn().mockImplementation((entity) => Promise.resolve(entity)),
    };

    employeeRepo = {
      findOne: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        BalancesService,
        { provide: getRepositoryToken(TimeOffBalance), useValue: balanceRepo },
        { provide: getRepositoryToken(Employee), useValue: employeeRepo },
      ],
    }).compile();

    service = module.get<BalancesService>(BalancesService);
  });

  describe('findByEmployee', () => {
    it('should return all balances for an existing employee', async () => {
      employeeRepo.findOne.mockResolvedValue(mockEmployee as Employee);
      const balance = mockBalance();
      balanceRepo.find.mockResolvedValue([balance]);

      const result = await service.findByEmployee('emp-1');

      expect(result.employeeId).toBe('emp-1');
      expect(result.balances).toHaveLength(1);
      expect(result.balances[0]).toEqual({
        locationId: 'loc-1',
        locationName: 'New York',
        totalDays: 20,
        usedDays: 5,
        pendingDays: 2,
        availableDays: 13,
        lastSyncedAt: null,
      });
    });

    it('should throw NotFoundException for non-existent employee', async () => {
      employeeRepo.findOne.mockResolvedValue(null);
      await expect(service.findByEmployee('emp-999')).rejects.toThrow(
        NotFoundException,
      );
    });

    it('should return empty balances array when employee has no balances', async () => {
      employeeRepo.findOne.mockResolvedValue(mockEmployee as Employee);
      balanceRepo.find.mockResolvedValue([]);

      const result = await service.findByEmployee('emp-1');
      expect(result.balances).toHaveLength(0);
    });
  });

  describe('findOne', () => {
    it('should return a specific balance', async () => {
      const balance = mockBalance();
      balanceRepo.findOne.mockResolvedValue(balance);

      const result = await service.findOne('emp-1', 'loc-1');
      expect(result).toBe(balance);
    });

    it('should throw NotFoundException when balance not found', async () => {
      balanceRepo.findOne.mockResolvedValue(null);
      await expect(service.findOne('emp-1', 'loc-999')).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('triggerSync', () => {
    it('should return in_progress status', async () => {
      const result = await service.triggerSync();
      expect(result.status).toBe('in_progress');
      expect(result.startedAt).toBeDefined();
    });
  });

  describe('reservePending', () => {
    it('should increment pendingDays and recompute available', async () => {
      const balance = mockBalance(); // total=20, used=5, pending=2, available=13
      balanceRepo.findOne.mockResolvedValue(balance);

      const result = await service.reservePending('emp-1', 'loc-1', 3);

      expect(result.pendingDays).toBe(5); // 2 + 3
      expect(result.availableDays).toBe(10); // 20 - 5 - 5
    });

    it('should throw NotFoundException if balance does not exist', async () => {
      balanceRepo.findOne.mockResolvedValue(null);
      await expect(
        service.reservePending('emp-1', 'loc-999', 1),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('releasePending', () => {
    it('should decrement pendingDays and recompute available', async () => {
      const balance = mockBalance(); // pending=2
      balanceRepo.findOne.mockResolvedValue(balance);

      const result = await service.releasePending('emp-1', 'loc-1', 1);

      expect(result.pendingDays).toBe(1); // 2 - 1
      expect(result.availableDays).toBe(14); // 20 - 5 - 1
    });

    it('should clamp pendingDays to 0 (never go negative)', async () => {
      const balance = mockBalance(); // pending=2
      balanceRepo.findOne.mockResolvedValue(balance);

      const result = await service.releasePending('emp-1', 'loc-1', 10);

      expect(result.pendingDays).toBe(0);
      expect(result.availableDays).toBe(15); // 20 - 5 - 0
    });
  });

  describe('confirmUsage', () => {
    it('should move days from pending to used', async () => {
      const balance = mockBalance(); // used=5, pending=2
      balanceRepo.findOne.mockResolvedValue(balance);

      const result = await service.confirmUsage('emp-1', 'loc-1', 2);

      expect(result.pendingDays).toBe(0); // 2 - 2
      expect(result.usedDays).toBe(7); // 5 + 2
      expect(result.availableDays).toBe(13); // 20 - 7 - 0
    });

    it('should clamp pendingDays to 0 if confirming more than pending', async () => {
      const balance = mockBalance(); // pending=2
      balanceRepo.findOne.mockResolvedValue(balance);

      const result = await service.confirmUsage('emp-1', 'loc-1', 5);

      expect(result.pendingDays).toBe(0);
      expect(result.usedDays).toBe(10); // 5 + 5
      expect(result.availableDays).toBe(10); // 20 - 10 - 0
    });
  });

  describe('reverseUsage', () => {
    it('should decrement usedDays and recompute available', async () => {
      const balance = mockBalance(); // used=5
      balanceRepo.findOne.mockResolvedValue(balance);

      const result = await service.reverseUsage('emp-1', 'loc-1', 3);

      expect(result.usedDays).toBe(2); // 5 - 3
      expect(result.availableDays).toBe(16); // 20 - 2 - 2
    });

    it('should clamp usedDays to 0 (never go negative)', async () => {
      const balance = mockBalance(); // used=5
      balanceRepo.findOne.mockResolvedValue(balance);

      const result = await service.reverseUsage('emp-1', 'loc-1', 20);

      expect(result.usedDays).toBe(0);
      expect(result.availableDays).toBe(18); // 20 - 0 - 2
    });
  });
});
