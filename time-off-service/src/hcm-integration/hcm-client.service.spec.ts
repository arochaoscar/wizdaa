import { Test, TestingModule } from '@nestjs/testing';
import { HttpService } from '@nestjs/axios';
import { of, throwError } from 'rxjs';
import { AxiosResponse, AxiosHeaders } from 'axios';
import {
  HcmClientService,
  HcmBalanceResponse,
  HcmTimeOffPayload,
} from './hcm-client.service';

describe('HcmClientService', () => {
  let service: HcmClientService;
  let httpService: Record<string, jest.Mock>;

  const makeAxiosResponse = <T>(data: T): AxiosResponse<T> => ({
    data,
    status: 200,
    statusText: 'OK',
    headers: {},
    config: { headers: new AxiosHeaders() },
  });

  const makeAxiosError = (message = 'Network Error') => {
    const error = new Error(message) as any;
    error.isAxiosError = true;
    error.message = message;
    return error;
  };

  beforeEach(async () => {
    httpService = {
      get: jest.fn(),
      post: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        HcmClientService,
        { provide: HttpService, useValue: httpService },
      ],
    }).compile();

    service = module.get<HcmClientService>(HcmClientService);
  });

  describe('getBalance', () => {
    const balanceResponse: HcmBalanceResponse = {
      employeeId: 'emp-1',
      locationId: 'loc-1',
      totalDays: 20,
      usedDays: 5,
    };

    it('should return balance data on success', async () => {
      httpService.get.mockReturnValue(of(makeAxiosResponse(balanceResponse)));

      const result = await service.getBalance('emp-1', 'loc-1');

      expect(result).toEqual(balanceResponse);
      expect(httpService.get).toHaveBeenCalledWith('/hcm/balances/emp-1/loc-1');
    });

    it('should return null on HTTP failure', async () => {
      httpService.get.mockReturnValue(throwError(() => makeAxiosError()));

      const result = await service.getBalance('emp-1', 'loc-1');

      expect(result).toBeNull();
    });

    it('should reset failure counter on success', async () => {
      // Cause 3 failures first
      httpService.get.mockReturnValue(throwError(() => makeAxiosError()));
      await service.getBalance('emp-1', 'loc-1');
      await service.getBalance('emp-1', 'loc-1');
      await service.getBalance('emp-1', 'loc-1');

      // Then succeed
      httpService.get.mockReturnValue(of(makeAxiosResponse(balanceResponse)));
      const result = await service.getBalance('emp-1', 'loc-1');

      expect(result).toEqual(balanceResponse);

      // 4 more failures should not open circuit (counter was reset)
      httpService.get.mockReturnValue(throwError(() => makeAxiosError()));
      await service.getBalance('emp-1', 'loc-1');
      await service.getBalance('emp-1', 'loc-1');
      await service.getBalance('emp-1', 'loc-1');
      await service.getBalance('emp-1', 'loc-1');

      // 5th should still work (not circuit-broken yet, this is the 4th after reset)
      httpService.get.mockReturnValue(of(makeAxiosResponse(balanceResponse)));
      const result2 = await service.getBalance('emp-1', 'loc-1');
      expect(result2).toEqual(balanceResponse);
    });
  });

  describe('submitTimeOff', () => {
    const payload: HcmTimeOffPayload = {
      employeeId: 'emp-1',
      locationId: 'loc-1',
      type: 'vacation',
      startDate: '2026-05-05',
      endDate: '2026-05-09',
      numberOfDays: 5,
    };

    it('should return true on success', async () => {
      httpService.post.mockReturnValue(of(makeAxiosResponse({ ok: true })));

      const result = await service.submitTimeOff(payload);

      expect(result).toBe(true);
      expect(httpService.post).toHaveBeenCalledWith('/hcm/time-off', payload);
    });

    it('should return false on HTTP failure', async () => {
      httpService.post.mockReturnValue(throwError(() => makeAxiosError()));

      const result = await service.submitTimeOff(payload);

      expect(result).toBe(false);
    });
  });

  describe('circuit breaker', () => {
    it('should open after 5 consecutive failures', async () => {
      httpService.get.mockReturnValue(throwError(() => makeAxiosError()));

      // 5 failures
      for (let i = 0; i < 5; i++) {
        await service.getBalance('emp-1', 'loc-1');
      }

      // 6th call should not make HTTP call
      httpService.get.mockClear();
      const result = await service.getBalance('emp-1', 'loc-1');

      expect(result).toBeNull();
      expect(httpService.get).not.toHaveBeenCalled();
    });

    it('should return null for getBalance when circuit is open', async () => {
      httpService.get.mockReturnValue(throwError(() => makeAxiosError()));

      for (let i = 0; i < 5; i++) {
        await service.getBalance('emp-1', 'loc-1');
      }

      const result = await service.getBalance('emp-1', 'loc-1');
      expect(result).toBeNull();
    });

    it('should return false for submitTimeOff when circuit is open', async () => {
      httpService.get.mockReturnValue(throwError(() => makeAxiosError()));

      for (let i = 0; i < 5; i++) {
        await service.getBalance('emp-1', 'loc-1');
      }

      httpService.post.mockClear();
      const result = await service.submitTimeOff({
        employeeId: 'emp-1',
        locationId: 'loc-1',
        type: 'vacation',
        startDate: '2026-05-05',
        endDate: '2026-05-09',
        numberOfDays: 5,
      });

      expect(result).toBe(false);
      expect(httpService.post).not.toHaveBeenCalled();
    });

    it('should auto-close circuit after 30 seconds', async () => {
      httpService.get.mockReturnValue(throwError(() => makeAxiosError()));

      // Open the circuit
      for (let i = 0; i < 5; i++) {
        await service.getBalance('emp-1', 'loc-1');
      }

      // Advance time by 31 seconds
      const originalDateNow = Date.now;
      const now = Date.now();
      Date.now = jest.fn().mockReturnValue(now + 31_000);

      // Also mock Date constructor for `new Date()` comparison in isCircuitOpen
      const OriginalDate = global.Date;
      const mockDate = class extends OriginalDate {
        constructor(...args: any[]) {
          if (args.length === 0) {
            super(now + 31_000);
          } else {
            super(...(args as [any]));
          }
        }
        static now() {
          return now + 31_000;
        }
      } as DateConstructor;
      global.Date = mockDate;

      const balanceResponse: HcmBalanceResponse = {
        employeeId: 'emp-1',
        locationId: 'loc-1',
        totalDays: 20,
        usedDays: 5,
      };
      httpService.get.mockReturnValue(of(makeAxiosResponse(balanceResponse)));

      const result = await service.getBalance('emp-1', 'loc-1');

      expect(result).toEqual(balanceResponse);
      expect(httpService.get).toHaveBeenCalled();

      // Restore
      global.Date = OriginalDate;
      Date.now = originalDateNow;
    });

    it('should keep circuit open before 30 seconds', async () => {
      const originalDateNow = Date.now;
      const now = Date.now();

      httpService.get.mockReturnValue(throwError(() => makeAxiosError()));

      // Open the circuit
      for (let i = 0; i < 5; i++) {
        await service.getBalance('emp-1', 'loc-1');
      }

      // Advance time by only 10 seconds
      const OriginalDate = global.Date;
      const mockDate = class extends OriginalDate {
        constructor(...args: any[]) {
          if (args.length === 0) {
            super(now + 10_000);
          } else {
            super(...(args as [any]));
          }
        }
        static now() {
          return now + 10_000;
        }
      } as DateConstructor;
      global.Date = mockDate;

      httpService.get.mockClear();
      const result = await service.getBalance('emp-1', 'loc-1');

      expect(result).toBeNull();
      expect(httpService.get).not.toHaveBeenCalled();

      // Restore
      global.Date = OriginalDate;
      Date.now = originalDateNow;
    });
  });
});
