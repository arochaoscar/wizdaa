import { Injectable, Logger } from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { firstValueFrom } from 'rxjs';
import { AxiosError } from 'axios';

/** Response shape returned by the HCM realtime balance API. */
export interface HcmBalanceResponse {
  employeeId: string;
  locationId: string;
  /** Total entitled days as reported by HCM (source of truth for entitlements). */
  totalDays: number;
  /** Days already consumed as tracked by HCM. */
  usedDays: number;
}

/** Payload sent to the HCM system when filing an approved time-off request. */
export interface HcmTimeOffPayload {
  employeeId: string;
  locationId: string;
  /** Type of time-off (e.g., "vacation", "sick"). */
  type: string;
  startDate: string;
  endDate: string;
  numberOfDays: number;
}

/**
 * HTTP client for communicating with the external HCM system.
 * Implements a circuit breaker pattern to avoid cascading failures
 * when the HCM is unresponsive or returning errors.
 */
@Injectable()
export class HcmClientService {
  private readonly logger = new Logger(HcmClientService.name);
  /** Tracks consecutive HCM call failures for the circuit breaker. */
  private consecutiveFailures = 0;
  /** Timestamp until which the circuit breaker remains open (no calls allowed). */
  private circuitOpenUntil: Date | null = null;

  constructor(private readonly httpService: HttpService) {}

  /**
   * Fetches the realtime balance for an employee at a location from HCM.
   * Returns null if the circuit breaker is open or the call fails.
   * @param employeeId - UUID of the employee
   * @param locationId - UUID of the location
   * @returns The HCM balance data, or null on failure
   */
  async getBalance(
    employeeId: string,
    locationId: string,
  ): Promise<HcmBalanceResponse | null> {
    if (this.isCircuitOpen()) {
      this.logger.warn('Circuit breaker is open, skipping HCM call');
      return null;
    }

    try {
      const { data } = await firstValueFrom(
        this.httpService.get<HcmBalanceResponse>(
          `/hcm/balances/${employeeId}/${locationId}`,
        ),
      );
      this.consecutiveFailures = 0;
      return data;
    } catch (error) {
      this.handleFailure(error as AxiosError);
      return null;
    }
  }

  /**
   * Submits an approved time-off request to the HCM system.
   * Returns false if the circuit breaker is open or the call fails.
   * @param payload - Time-off details to register in HCM
   * @returns true if the submission succeeded, false otherwise
   */
  async submitTimeOff(payload: HcmTimeOffPayload): Promise<boolean> {
    if (this.isCircuitOpen()) {
      this.logger.warn('Circuit breaker is open, skipping HCM call');
      return false;
    }

    try {
      await firstValueFrom(
        this.httpService.post('/hcm/time-off', payload),
      );
      this.consecutiveFailures = 0;
      return true;
    } catch (error) {
      this.handleFailure(error as AxiosError);
      return false;
    }
  }

  /** Checks whether the circuit breaker is currently open (blocking calls). */
  private isCircuitOpen(): boolean {
    if (!this.circuitOpenUntil) return false;
    if (new Date() > this.circuitOpenUntil) {
      this.circuitOpenUntil = null;
      this.consecutiveFailures = 0;
      return false;
    }
    return true;
  }

  /** Records a failure, incrementing the counter and opening the circuit after 5 consecutive failures. */
  private handleFailure(error: AxiosError): void {
    this.consecutiveFailures++;
    this.logger.error(
      `HCM call failed (${this.consecutiveFailures} consecutive): ${error.message}`,
    );
    if (this.consecutiveFailures >= 5) {
      this.circuitOpenUntil = new Date(Date.now() + 30_000);
      this.logger.warn('Circuit breaker opened for 30s');
    }
  }
}
