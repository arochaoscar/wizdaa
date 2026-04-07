import { Test, TestingModule } from '@nestjs/testing';
import { HcmIntegrationController } from './hcm-integration.controller';
import { ReconciliationService } from './reconciliation.service';

describe('HcmIntegrationController', () => {
  let controller: HcmIntegrationController;
  let service: Record<string, jest.Mock>;

  beforeEach(async () => {
    service = {
      processBatchSync: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [HcmIntegrationController],
      providers: [{ provide: ReconciliationService, useValue: service }],
    }).compile();

    controller = module.get(HcmIntegrationController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  describe('batchSync', () => {
    it('should delegate to reconciliationService.processBatchSync with the balances array', async () => {
      const balances = [
        { employeeId: 'emp-123', locationId: 'loc-1', totalDays: 20, usedDays: 5 },
        { employeeId: 'emp-456', locationId: 'loc-2', totalDays: 15, usedDays: 3 },
      ];
      const expected = { processed: 2, failed: 0, results: [] };
      service.processBatchSync.mockResolvedValue(expected);

      const result = await controller.batchSync({ balances });

      expect(service.processBatchSync).toHaveBeenCalledWith(balances);
      expect(result).toEqual(expected);
    });

    it('should handle an empty balances array', async () => {
      const expected = { processed: 0, failed: 0, results: [] };
      service.processBatchSync.mockResolvedValue(expected);

      const result = await controller.batchSync({ balances: [] });

      expect(service.processBatchSync).toHaveBeenCalledWith([]);
      expect(result).toEqual(expected);
    });
  });
});
