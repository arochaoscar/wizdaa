import { Test, TestingModule } from '@nestjs/testing';
import { TimeOffRequestsController } from './time-off-requests.controller';
import { TimeOffRequestsService } from './time-off-requests.service';
import { CreateTimeOffRequestDto } from './dto/create-time-off-request.dto';
import { RejectTimeOffRequestDto } from './dto/reject-time-off-request.dto';

describe('TimeOffRequestsController', () => {
  let controller: TimeOffRequestsController;
  let service: Record<string, jest.Mock>;

  beforeEach(async () => {
    service = {
      create: jest.fn(),
      findOne: jest.fn(),
      findAll: jest.fn(),
      approve: jest.fn(),
      reject: jest.fn(),
      cancel: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [TimeOffRequestsController],
      providers: [{ provide: TimeOffRequestsService, useValue: service }],
    }).compile();

    controller = module.get(TimeOffRequestsController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  describe('create', () => {
    it('should delegate to requestsService.create with the dto', async () => {
      const dto: CreateTimeOffRequestDto = {
        employeeId: 'emp-123',
        locationId: 'loc-1',
        startDate: '2026-05-01',
        endDate: '2026-05-05',
        numberOfDays: 3,
        reason: 'Vacation',
      };
      const expected = { id: 'req-1', ...dto, status: 'pending' };
      service.create.mockResolvedValue(expected);

      const result = await controller.create(dto);

      expect(service.create).toHaveBeenCalledWith(dto);
      expect(result).toEqual(expected);
    });
  });

  describe('findOne', () => {
    it('should delegate to requestsService.findOne with the id', async () => {
      const expected = { id: 'req-1', status: 'pending' };
      service.findOne.mockResolvedValue(expected);

      const result = await controller.findOne('req-1');

      expect(service.findOne).toHaveBeenCalledWith('req-1');
      expect(result).toEqual(expected);
    });
  });

  describe('findAll', () => {
    it('should delegate to requestsService.findAll with employeeId and status', async () => {
      const expected = [{ id: 'req-1' }, { id: 'req-2' }];
      service.findAll.mockResolvedValue(expected);

      const result = await controller.findAll('emp-123', 'pending');

      expect(service.findAll).toHaveBeenCalledWith('emp-123', 'pending');
      expect(result).toEqual(expected);
    });

    it('should pass undefined when no filters are provided', async () => {
      service.findAll.mockResolvedValue([]);

      const result = await controller.findAll(undefined, undefined);

      expect(service.findAll).toHaveBeenCalledWith(undefined, undefined);
      expect(result).toEqual([]);
    });
  });

  describe('approve', () => {
    it('should delegate to requestsService.approve with the id', async () => {
      const expected = { id: 'req-1', status: 'approved' };
      service.approve.mockResolvedValue(expected);

      const result = await controller.approve('req-1');

      expect(service.approve).toHaveBeenCalledWith('req-1');
      expect(result).toEqual(expected);
    });
  });

  describe('reject', () => {
    it('should delegate to requestsService.reject with id and reason', async () => {
      const dto: RejectTimeOffRequestDto = { reason: 'Insufficient coverage' };
      const expected = { id: 'req-1', status: 'rejected' };
      service.reject.mockResolvedValue(expected);

      const result = await controller.reject('req-1', dto);

      expect(service.reject).toHaveBeenCalledWith('req-1', 'Insufficient coverage');
      expect(result).toEqual(expected);
    });

    it('should pass undefined reason when dto has no reason', async () => {
      const dto: RejectTimeOffRequestDto = {};
      const expected = { id: 'req-1', status: 'rejected' };
      service.reject.mockResolvedValue(expected);

      const result = await controller.reject('req-1', dto);

      expect(service.reject).toHaveBeenCalledWith('req-1', undefined);
      expect(result).toEqual(expected);
    });
  });

  describe('cancel', () => {
    it('should delegate to requestsService.cancel with the id', async () => {
      const expected = { id: 'req-1', status: 'cancelled' };
      service.cancel.mockResolvedValue(expected);

      const result = await controller.cancel('req-1');

      expect(service.cancel).toHaveBeenCalledWith('req-1');
      expect(result).toEqual(expected);
    });
  });
});
