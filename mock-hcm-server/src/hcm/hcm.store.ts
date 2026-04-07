import { Injectable } from '@nestjs/common';

/** Represents an employee's time-off balance as stored in the mock HCM. */
export interface HcmBalance {
  employeeId: string;
  locationId: string;
  totalDays: number;
  usedDays: number;
}

/** Record of a time-off filing stored in the mock HCM. */
export interface HcmTimeOff {
  employeeId: string;
  locationId: string;
  type: string;
  startDate: string;
  endDate: string;
  numberOfDays: number;
  filedAt: string;
}

/**
 * In-memory store simulating the external HCM system's data layer.
 * Holds balances and time-off filings, and supports chaos mode for
 * simulating random HCM failures during testing.
 */
@Injectable()
export class HcmStore {
  private balances: Map<string, HcmBalance> = new Map();
  private timeOffs: HcmTimeOff[] = [];
  /** When true, calls have a random chance of failing based on chaosRate. */
  private chaosMode = false;
  /** Probability (0-1) that a call will fail when chaos mode is active. */
  private chaosRate = 0.2;

  /** Generates a composite map key from employee and location IDs. */
  private key(employeeId: string, locationId: string): string {
    return `${employeeId}:${locationId}`;
  }

  /**
   * Sets or overwrites a balance record in the store.
   * @param balance - The balance data to store
   */
  setBalance(balance: HcmBalance): void {
    this.balances.set(this.key(balance.employeeId, balance.locationId), {
      ...balance,
    });
  }

  /**
   * Retrieves a balance by employee and location.
   * @param employeeId - Employee identifier
   * @param locationId - Location identifier
   * @returns The balance record, or undefined if not found
   */
  getBalance(employeeId: string, locationId: string): HcmBalance | undefined {
    return this.balances.get(this.key(employeeId, locationId));
  }

  /**
   * Returns all balance records currently in the store.
   * @returns Array of all HcmBalance entries
   */
  getAllBalances(): HcmBalance[] {
    return Array.from(this.balances.values());
  }

  /**
   * Files a time-off request in the mock HCM, deducting from the balance.
   * Validates that the balance exists and has sufficient available days.
   * @param employeeId - Employee identifier
   * @param locationId - Location identifier
   * @param type - Type of time-off (e.g., "vacation")
   * @param startDate - ISO date string for the start
   * @param endDate - ISO date string for the end
   * @param numberOfDays - Number of days to deduct
   * @returns Object with success flag and optional error message
   */
  fileTimeOff(
    employeeId: string,
    locationId: string,
    type: string,
    startDate: string,
    endDate: string,
    numberOfDays: number,
  ): { success: boolean; error?: string } {
    const balance = this.getBalance(employeeId, locationId);
    if (!balance) {
      return { success: false, error: 'Invalid dimensions: balance not found' };
    }

    const available = balance.totalDays - balance.usedDays;
    if (numberOfDays > available) {
      return {
        success: false,
        error: `Insufficient balance: requested ${numberOfDays}, available ${available}`,
      };
    }

    balance.usedDays += numberOfDays;
    this.timeOffs.push({
      employeeId,
      locationId,
      type,
      startDate,
      endDate,
      numberOfDays,
      filedAt: new Date().toISOString(),
    });

    return { success: true };
  }

  /**
   * Simulates an HCM-side work anniversary bonus by adding days to totalDays.
   * Models the scenario where the HCM independently changes balances.
   * @param employeeId - Employee identifier
   * @param locationId - Location identifier
   * @param bonusDays - Number of bonus days to add
   * @returns true if the balance was found and updated, false otherwise
   */
  simulateAnniversaryBonus(
    employeeId: string,
    locationId: string,
    bonusDays: number,
  ): boolean {
    const balance = this.getBalance(employeeId, locationId);
    if (!balance) return false;
    balance.totalDays += bonusDays;
    return true;
  }

  /**
   * Simulates an annual balance refresh, resetting usedDays to zero and setting new totalDays.
   * Models the yearly entitlement renewal in the HCM.
   * @param employeeId - Employee identifier
   * @param locationId - Location identifier
   * @param newTotalDays - New total entitled days for the period
   * @returns true if the balance was found and updated, false otherwise
   */
  simulateAnnualRefresh(
    employeeId: string,
    locationId: string,
    newTotalDays: number,
  ): boolean {
    const balance = this.getBalance(employeeId, locationId);
    if (!balance) return false;
    balance.totalDays = newTotalDays;
    balance.usedDays = 0;
    return true;
  }

  /**
   * Toggles chaos mode, which introduces random failures on HCM operations.
   * @param enabled - Whether to enable chaos mode
   * @param rate - Optional failure probability (0-1), defaults to 0.2
   */
  setChaosMode(enabled: boolean, rate?: number): void {
    this.chaosMode = enabled;
    if (rate !== undefined) this.chaosRate = rate;
  }

  /** Returns true if chaos mode is active and a random check triggers a failure. */
  shouldFail(): boolean {
    return this.chaosMode && Math.random() < this.chaosRate;
  }

  /** Resets the store to a clean state, clearing all balances, time-offs, and chaos mode. */
  reset(): void {
    this.balances.clear();
    this.timeOffs = [];
    this.chaosMode = false;
  }
}
