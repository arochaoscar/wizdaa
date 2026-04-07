import { Test, TestingModule } from '@nestjs/testing';
import { BalancesController } from './balances.controller';
import { BalancesService } from './balances.service';

describe('BalancesController', () => {
  let controller: BalancesController;
  let service: Record<string, jest.Mock>;

  beforeEach(async () => {
    service = {
      findByEmployee: jest.fn(),
      findOne: jest.fn(),
      triggerSync: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [BalancesController],
      providers: [{ provide: BalancesService, useValue: service }],
    }).compile();

    controller = module.get(BalancesController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  describe('findByEmployee', () => {
    it('should delegate to balancesService.findByEmployee and return its result', async () => {
      const expected = {
        employeeId: 'emp-123',
        balances: [{ locationId: 'loc-1', totalDays: 20, usedDays: 5 }],
      };
      service.findByEmployee.mockResolvedValue(expected);

      const result = await controller.findByEmployee('emp-123');

      expect(service.findByEmployee).toHaveBeenCalledWith('emp-123');
      expect(result).toEqual(expected);
    });
  });

  describe('findOne', () => {
    it('should delegate to balancesService.findOne with employeeId and locationId', async () => {
      const expected = { employeeId: 'emp-123', locationId: 'loc-1', totalDays: 20, usedDays: 5 };
      service.findOne.mockResolvedValue(expected);

      const result = await controller.findOne('emp-123', 'loc-1');

      expect(service.findOne).toHaveBeenCalledWith('emp-123', 'loc-1');
      expect(result).toEqual(expected);
    });
  });

  describe('triggerSync', () => {
    it('should delegate to balancesService.triggerSync and return its result', async () => {
      const expected = { status: 'sync_started' };
      service.triggerSync.mockResolvedValue(expected);

      const result = await controller.triggerSync();

      expect(service.triggerSync).toHaveBeenCalled();
      expect(result).toEqual(expected);
    });
  });
});
