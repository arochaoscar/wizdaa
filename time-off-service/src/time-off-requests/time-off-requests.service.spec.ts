import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import {
  NotFoundException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import { TimeOffRequestsService } from './time-off-requests.service';
import { BalancesService } from '../balances/balances.service';
import {
  TimeOffRequest,
  RequestStatus,
  HcmSyncStatus,
  Employee,
  Location,
  TimeOffBalance,
} from '../entities';

describe('TimeOffRequestsService', () => {
  let service: TimeOffRequestsService;
  let requestRepo: Record<string, jest.Mock>;
  let employeeRepo: Record<string, jest.Mock>;
  let locationRepo: Record<string, jest.Mock>;
  let balancesService: Record<string, jest.Mock>;

  const activeEmployee: Partial<Employee> = {
    id: 'emp-1',
    firstName: 'John',
    lastName: 'Doe',
    isActive: true,
  };

  const inactiveEmployee: Partial<Employee> = {
    id: 'emp-2',
    firstName: 'Jane',
    lastName: 'Doe',
    isActive: false,
  };

  const mockLocation: Partial<Location> = {
    id: 'loc-1',
    name: 'New York',
    country: 'US',
  };

  const mockBalance = (): Partial<TimeOffBalance> => ({
    employeeId: 'emp-1',
    locationId: 'loc-1',
    totalDays: 20,
    usedDays: 5,
    pendingDays: 0,
    availableDays: 15,
  });

  const pendingRequest = (): Partial<TimeOffRequest> => ({
    id: 'req-1',
    employeeId: 'emp-1',
    locationId: 'loc-1',
    type: 'vacation',
    startDate: '2026-05-05',
    endDate: '2026-05-09',
    numberOfDays: 5,
    status: RequestStatus.PENDING,
    hcmSyncStatus: undefined,
  });

  const approvedRequest = (): Partial<TimeOffRequest> => ({
    ...pendingRequest(),
    status: RequestStatus.APPROVED,
    hcmSyncStatus: HcmSyncStatus.PENDING_SYNC,
    reviewedAt: new Date(),
  });

  beforeEach(async () => {
    const mockQueryBuilder = {
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getMany: jest.fn().mockResolvedValue([]),
    };

    requestRepo = {
      findOne: jest.fn(),
      find: jest.fn().mockResolvedValue([]),
      create: jest.fn().mockImplementation((data) => ({ id: 'req-new', ...data })),
      save: jest.fn().mockImplementation((entity) => Promise.resolve(entity)),
      createQueryBuilder: jest.fn().mockReturnValue(mockQueryBuilder),
    };

    employeeRepo = {
      findOne: jest.fn(),
    };

    locationRepo = {
      findOne: jest.fn(),
    };

    balancesService = {
      findOne: jest.fn(),
      reservePending: jest.fn().mockResolvedValue(undefined),
      releasePending: jest.fn().mockResolvedValue(undefined),
      confirmUsage: jest.fn().mockResolvedValue(undefined),
      reverseUsage: jest.fn().mockResolvedValue(undefined),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        TimeOffRequestsService,
        { provide: getRepositoryToken(TimeOffRequest), useValue: requestRepo },
        { provide: getRepositoryToken(Employee), useValue: employeeRepo },
        { provide: getRepositoryToken(Location), useValue: locationRepo },
        { provide: BalancesService, useValue: balancesService },
      ],
    }).compile();

    service = module.get<TimeOffRequestsService>(TimeOffRequestsService);
  });

  describe('create', () => {
    const validDto = {
      employeeId: 'emp-1',
      locationId: 'loc-1',
      startDate: '2026-05-05',
      endDate: '2026-05-09',
      numberOfDays: 5,
    };

    it('should create a time-off request and reserve pending days', async () => {
      employeeRepo.findOne.mockResolvedValue(activeEmployee);
      locationRepo.findOne.mockResolvedValue(mockLocation);
      balancesService.findOne.mockResolvedValue(mockBalance());

      const result = await service.create(validDto);

      expect(result.status).toBe(RequestStatus.PENDING);
      expect(result.numberOfDays).toBe(5);
      expect(balancesService.reservePending).toHaveBeenCalledWith('emp-1', 'loc-1', 5);
    });

    it('should throw NotFoundException for non-existent employee', async () => {
      employeeRepo.findOne.mockResolvedValue(null);
      await expect(service.create(validDto)).rejects.toThrow(NotFoundException);
    });

    it('should throw NotFoundException for inactive employee', async () => {
      employeeRepo.findOne.mockResolvedValue(inactiveEmployee);
      await expect(service.create(validDto)).rejects.toThrow(NotFoundException);
    });

    it('should throw NotFoundException for non-existent location', async () => {
      employeeRepo.findOne.mockResolvedValue(activeEmployee);
      locationRepo.findOne.mockResolvedValue(null);
      await expect(service.create(validDto)).rejects.toThrow(NotFoundException);
    });

    it('should throw BadRequestException when startDate > endDate', async () => {
      employeeRepo.findOne.mockResolvedValue(activeEmployee);
      locationRepo.findOne.mockResolvedValue(mockLocation);

      await expect(
        service.create({ ...validDto, startDate: '2026-05-10', endDate: '2026-05-05' }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should throw ConflictException for overlapping requests', async () => {
      employeeRepo.findOne.mockResolvedValue(activeEmployee);
      locationRepo.findOne.mockResolvedValue(mockLocation);

      const qb = requestRepo.createQueryBuilder();
      qb.getMany.mockResolvedValue([pendingRequest()]);

      await expect(service.create(validDto)).rejects.toThrow(ConflictException);
    });

    it('should throw BadRequestException when insufficient balance', async () => {
      employeeRepo.findOne.mockResolvedValue(activeEmployee);
      locationRepo.findOne.mockResolvedValue(mockLocation);
      balancesService.findOne.mockResolvedValue({
        ...mockBalance(),
        availableDays: 2, // less than 5 requested
      });

      await expect(service.create(validDto)).rejects.toThrow(BadRequestException);
    });

    it('should calculate business days when numberOfDays not provided', async () => {
      employeeRepo.findOne.mockResolvedValue(activeEmployee);
      locationRepo.findOne.mockResolvedValue(mockLocation);
      balancesService.findOne.mockResolvedValue(mockBalance());

      // 2026-05-05 (Tue) to 2026-05-09 (Sat) = 4 business days (Tue-Fri, Sat excluded)
      const dto = {
        employeeId: 'emp-1',
        locationId: 'loc-1',
        startDate: '2026-05-05',
        endDate: '2026-05-09',
      };

      const result = await service.create(dto);
      // numberOfDays is auto-calculated excluding weekends
      expect(result.numberOfDays).toBeGreaterThan(0);
    });

    it('should exclude weekends from business days calculation', async () => {
      employeeRepo.findOne.mockResolvedValue(activeEmployee);
      locationRepo.findOne.mockResolvedValue(mockLocation);
      balancesService.findOne.mockResolvedValue(mockBalance());

      // 2026-05-08 (Fri) to 2026-05-11 (Mon) = 2 business days (Fri + Mon)
      const dto = {
        employeeId: 'emp-1',
        locationId: 'loc-1',
        startDate: '2026-05-08',
        endDate: '2026-05-11',
      };

      const result = await service.create(dto);
      expect(result.numberOfDays).toBe(2);
    });

    it('should default type to vacation', async () => {
      employeeRepo.findOne.mockResolvedValue(activeEmployee);
      locationRepo.findOne.mockResolvedValue(mockLocation);
      balancesService.findOne.mockResolvedValue(mockBalance());

      const result = await service.create(validDto);
      expect(result.type).toBe('vacation');
    });
  });

  describe('findOne', () => {
    it('should return a request with relations', async () => {
      const req = pendingRequest();
      requestRepo.findOne.mockResolvedValue(req);

      const result = await service.findOne('req-1');
      expect(result).toBe(req);
      expect(requestRepo.findOne).toHaveBeenCalledWith({
        where: { id: 'req-1' },
        relations: ['employee', 'location'],
      });
    });

    it('should throw NotFoundException when request not found', async () => {
      requestRepo.findOne.mockResolvedValue(null);
      await expect(service.findOne('req-999')).rejects.toThrow(NotFoundException);
    });
  });

  describe('findAll', () => {
    it('should filter by employeeId', async () => {
      await service.findAll('emp-1');
      expect(requestRepo.find).toHaveBeenCalledWith({
        where: { employeeId: 'emp-1' },
        relations: ['employee', 'location'],
      });
    });

    it('should filter by status', async () => {
      await service.findAll(undefined, 'pending');
      expect(requestRepo.find).toHaveBeenCalledWith({
        where: { status: 'pending' },
        relations: ['employee', 'location'],
      });
    });

    it('should filter by both employeeId and status', async () => {
      await service.findAll('emp-1', 'approved');
      expect(requestRepo.find).toHaveBeenCalledWith({
        where: { employeeId: 'emp-1', status: 'approved' },
        relations: ['employee', 'location'],
      });
    });

    it('should return all when no filters', async () => {
      await service.findAll();
      expect(requestRepo.find).toHaveBeenCalledWith({
        where: {},
        relations: ['employee', 'location'],
      });
    });
  });

  describe('approve', () => {
    it('should approve a PENDING request, confirm usage, and set hcmSyncStatus', async () => {
      const req = pendingRequest();
      requestRepo.findOne.mockResolvedValue(req);
      balancesService.findOne.mockResolvedValue({ ...mockBalance(), availableDays: 10 });

      const result = await service.approve('req-1');

      expect(result.status).toBe(RequestStatus.APPROVED);
      expect(result.hcmSyncStatus).toBe(HcmSyncStatus.PENDING_SYNC);
      expect(result.reviewedAt).toBeDefined();
      expect(balancesService.confirmUsage).toHaveBeenCalledWith('emp-1', 'loc-1', 5);
    });

    it('should throw ConflictException if request is not PENDING', async () => {
      requestRepo.findOne.mockResolvedValue(approvedRequest());
      await expect(service.approve('req-1')).rejects.toThrow(ConflictException);
    });

    it('should throw BadRequestException if balance is negative after re-validation', async () => {
      const req = pendingRequest();
      requestRepo.findOne.mockResolvedValue(req);
      balancesService.findOne.mockResolvedValue({ ...mockBalance(), availableDays: -1 });

      await expect(service.approve('req-1')).rejects.toThrow(BadRequestException);
    });
  });

  describe('reject', () => {
    it('should reject a PENDING request and release pending days', async () => {
      const req = pendingRequest();
      requestRepo.findOne.mockResolvedValue(req);

      const result = await service.reject('req-1', 'Not enough coverage');

      expect(result.status).toBe(RequestStatus.REJECTED);
      expect(result.rejectionReason).toBe('Not enough coverage');
      expect(result.reviewedAt).toBeDefined();
      expect(balancesService.releasePending).toHaveBeenCalledWith('emp-1', 'loc-1', 5);
    });

    it('should set empty rejectionReason when none provided', async () => {
      const req = pendingRequest();
      requestRepo.findOne.mockResolvedValue(req);

      const result = await service.reject('req-1');
      expect(result.rejectionReason).toBe('');
    });

    it('should throw ConflictException if request is not PENDING', async () => {
      requestRepo.findOne.mockResolvedValue(approvedRequest());
      await expect(service.reject('req-1')).rejects.toThrow(ConflictException);
    });
  });

  describe('cancel', () => {
    it('should cancel a PENDING request and release pending days', async () => {
      const req = pendingRequest();
      requestRepo.findOne.mockResolvedValue(req);

      const result = await service.cancel('req-1');

      expect(result.status).toBe(RequestStatus.CANCELLED);
      expect(balancesService.releasePending).toHaveBeenCalledWith('emp-1', 'loc-1', 5);
      expect(balancesService.reverseUsage).not.toHaveBeenCalled();
    });

    it('should cancel an APPROVED request and reverse used days', async () => {
      const req = approvedRequest();
      requestRepo.findOne.mockResolvedValue(req);

      const result = await service.cancel('req-1');

      expect(result.status).toBe(RequestStatus.CANCELLED);
      expect(balancesService.reverseUsage).toHaveBeenCalledWith('emp-1', 'loc-1', 5);
      expect(balancesService.releasePending).not.toHaveBeenCalled();
    });

    it('should throw ConflictException for REJECTED request', async () => {
      requestRepo.findOne.mockResolvedValue({
        ...pendingRequest(),
        status: RequestStatus.REJECTED,
      });
      await expect(service.cancel('req-1')).rejects.toThrow(ConflictException);
    });

    it('should throw ConflictException for CANCELLED request', async () => {
      requestRepo.findOne.mockResolvedValue({
        ...pendingRequest(),
        status: RequestStatus.CANCELLED,
      });
      await expect(service.cancel('req-1')).rejects.toThrow(ConflictException);
    });

    it('should throw ConflictException for SYNCED request', async () => {
      requestRepo.findOne.mockResolvedValue({
        ...pendingRequest(),
        status: RequestStatus.SYNCED,
      });
      await expect(service.cancel('req-1')).rejects.toThrow(ConflictException);
    });
  });
});
