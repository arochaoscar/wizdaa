import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { TimeOffBalance, Employee } from '../entities';

/**
 * Manages employee time-off balances and their synchronization state.
 * Provides operations for reserving, releasing, and confirming balance usage
 * as part of the time-off request lifecycle.
 */
@Injectable()
export class BalancesService {
  constructor(
    @InjectRepository(TimeOffBalance)
    private readonly balanceRepo: Repository<TimeOffBalance>,
    @InjectRepository(Employee)
    private readonly employeeRepo: Repository<Employee>,
  ) {}

  /**
   * Retrieves all time-off balances for a given employee across all locations.
   * @param employeeId - UUID of the employee
   * @returns Object containing employeeId and array of balance summaries per location
   * @throws {NotFoundException} If the employee does not exist
   */
  async findByEmployee(employeeId: string) {
    let employee = await this.employeeRepo.findOne({
      where: { id: employeeId },
    });
    if (!employee) {
      employee = await this.employeeRepo.findOne({
        where: { externalId: employeeId },
      });
    }
    if (!employee) {
      throw new NotFoundException(`Employee ${employeeId} not found`);
    }

    const balances = await this.balanceRepo.find({
      where: { employeeId: employee.id },
      relations: ['location'],
    });

    return {
      employeeId: employee.id,
      balances: balances.map((b) => ({
        locationId: b.locationId,
        locationName: b.location?.name,
        totalDays: b.totalDays,
        usedDays: b.usedDays,
        pendingDays: b.pendingDays,
        availableDays: b.availableDays,
        lastSyncedAt: b.lastSyncedAt,
      })),
    };
  }

  /**
   * Retrieves a specific balance for an employee at a given location.
   * @param employeeId - UUID of the employee
   * @param locationId - UUID of the location
   * @returns The matching TimeOffBalance entity with location relation loaded
   * @throws {NotFoundException} If no balance exists for the given employee-location pair
   */
  private async resolveEmployeeId(employeeId: string): Promise<string> {
    const employee = await this.employeeRepo.findOne({
      where: [{ id: employeeId }, { externalId: employeeId }],
    });
    return employee?.id ?? employeeId;
  }

  async findOne(employeeId: string, locationId: string) {
    const resolvedId = await this.resolveEmployeeId(employeeId);
    const balance = await this.balanceRepo.findOne({
      where: { employeeId: resolvedId, locationId },
      relations: ['location'],
    });
    if (!balance) {
      throw new NotFoundException(
        `Balance not found for employee ${employeeId} at location ${locationId}`,
      );
    }
    return balance;
  }

  /**
   * Triggers a manual balance synchronization with the external HCM system.
   * @returns Status object with sync start timestamp
   */
  async triggerSync() {
    // Will be implemented with HCM integration
    return {
      status: 'in_progress',
      startedAt: new Date().toISOString(),
    };
  }

  /**
   * Reserves days as pending when a new time-off request is created.
   * Increments pendingDays and recomputes availableDays accordingly.
   * @param employeeId - UUID of the employee
   * @param locationId - UUID of the location
   * @param days - Number of days to reserve
   * @returns The updated TimeOffBalance entity
   * @throws {NotFoundException} If the balance does not exist
   */
  async reservePending(
    employeeId: string,
    locationId: string,
    days: number,
  ): Promise<TimeOffBalance> {
    const balance = await this.findOne(employeeId, locationId);
    balance.pendingDays += days;
    balance.recomputeAvailable();
    return this.balanceRepo.save(balance);
  }

  /**
   * Releases previously reserved pending days when a request is rejected or cancelled.
   * Decrements pendingDays (floored at zero) and recomputes availableDays.
   * @param employeeId - UUID of the employee
   * @param locationId - UUID of the location
   * @param days - Number of pending days to release
   * @returns The updated TimeOffBalance entity
   * @throws {NotFoundException} If the balance does not exist
   */
  async releasePending(
    employeeId: string,
    locationId: string,
    days: number,
  ): Promise<TimeOffBalance> {
    const balance = await this.findOne(employeeId, locationId);
    balance.pendingDays = Math.max(0, balance.pendingDays - days);
    balance.recomputeAvailable();
    return this.balanceRepo.save(balance);
  }

  /**
   * Confirms balance usage when a request is approved.
   * Moves days from pending to used and recomputes availableDays.
   * @param employeeId - UUID of the employee
   * @param locationId - UUID of the location
   * @param days - Number of days to confirm as used
   * @returns The updated TimeOffBalance entity
   * @throws {NotFoundException} If the balance does not exist
   */
  async confirmUsage(
    employeeId: string,
    locationId: string,
    days: number,
  ): Promise<TimeOffBalance> {
    const balance = await this.findOne(employeeId, locationId);
    balance.pendingDays = Math.max(0, balance.pendingDays - days);
    balance.usedDays += days;
    balance.recomputeAvailable();
    return this.balanceRepo.save(balance);
  }

  /**
   * Reverses previously confirmed usage when an approved request is cancelled.
   * Decrements usedDays (floored at zero) and recomputes availableDays.
   * @param employeeId - UUID of the employee
   * @param locationId - UUID of the location
   * @param days - Number of used days to reverse
   * @returns The updated TimeOffBalance entity
   * @throws {NotFoundException} If the balance does not exist
   */
  async reverseUsage(
    employeeId: string,
    locationId: string,
    days: number,
  ): Promise<TimeOffBalance> {
    const balance = await this.findOne(employeeId, locationId);
    balance.usedDays = Math.max(0, balance.usedDays - days);
    balance.recomputeAvailable();
    return this.balanceRepo.save(balance);
  }
}
