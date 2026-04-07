import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  Employee,
  Location,
  TimeOffBalance,
  SyncLog,
  SyncType,
  SyncDirection,
  SyncStatus,
} from '../entities';
import { HcmBalanceResponse } from './hcm-client.service';

/** A single balance record received from HCM during a batch sync push. */
export interface BatchBalanceRecord {
  employeeId: string;
  locationId: string;
  /** Total entitled days as reported by HCM. */
  totalDays: number;
  /** Days consumed as tracked by HCM. */
  usedDays: number;
}

/** Result summary returned after processing a batch balance sync from HCM. */
export interface BatchSyncResult {
  /** Number of records successfully processed. */
  processed: number;
  /** Number of records that failed during processing. */
  failed: number;
  /** Details of each failed record. */
  errors: Array<{ employeeId: string; locationId: string; error: string }>;
}

/**
 * Handles reconciliation of local balances with data received from the HCM system.
 * Supports both single-record realtime reconciliation and batch sync processing.
 * Applies conflict resolution rules: HCM is authoritative for totalDays,
 * while local state is authoritative for pendingDays.
 */
@Injectable()
export class ReconciliationService {
  private readonly logger = new Logger(ReconciliationService.name);

  constructor(
    @InjectRepository(Employee)
    private readonly employeeRepo: Repository<Employee>,
    @InjectRepository(Location)
    private readonly locationRepo: Repository<Location>,
    @InjectRepository(TimeOffBalance)
    private readonly balanceRepo: Repository<TimeOffBalance>,
    @InjectRepository(SyncLog)
    private readonly syncLogRepo: Repository<SyncLog>,
  ) {}

  /**
   * Ensures an Employee record exists for the given externalId.
   * Creates a placeholder if not found (HCM is source of truth).
   */
  private async ensureEmployee(externalId: string): Promise<Employee> {
    let employee = await this.employeeRepo.findOne({
      where: { externalId },
    });
    if (!employee) {
      employee = this.employeeRepo.create({
        externalId,
        firstName: 'HCM',
        lastName: `Employee ${externalId}`,
        email: `${externalId}@hcm-sync.local`,
      });
      employee = await this.employeeRepo.save(employee);
    }
    return employee;
  }

  /**
   * Ensures a Location record exists for the given external locationId.
   * Creates a placeholder if not found.
   */
  private async ensureLocation(externalId: string): Promise<Location> {
    let location = await this.locationRepo.findOne({
      where: { id: externalId },
    });
    if (!location) {
      location = this.locationRepo.create({
        name: `Location ${externalId}`,
        country: 'Unknown',
      });
      location = await this.locationRepo.save(location);
    }
    return location;
  }

  /**
   * Reconciles a single local balance against a realtime HCM response.
   * Updates totalDays from HCM while preserving local pendingDays.
   * @param local - The local TimeOffBalance entity to update
   * @param hcm - The balance data received from HCM realtime API
   * @returns The reconciled and persisted TimeOffBalance entity
   */
  async reconcileSingle(
    local: TimeOffBalance,
    hcm: HcmBalanceResponse,
  ): Promise<TimeOffBalance> {
    // HCM is authority for totalDays
    local.totalDays = hcm.totalDays;
    // Local is authority for pendingDays (HCM doesn't know about pending requests)
    // usedDays: trust local if we have approved requests accounting for the diff
    local.syncSource = 'hcm-realtime';
    local.lastSyncedAt = new Date();
    local.recomputeAvailable();
    return this.balanceRepo.save(local);
  }

  /**
   * Processes a batch of balance records pushed from HCM.
   * Creates new balances for unknown employee-location pairs and reconciles
   * existing ones. Logs the sync operation to the SyncLog audit trail.
   * @param records - Array of balance records from HCM batch push
   * @returns Summary of processed/failed records with error details
   */
  async processBatchSync(
    records: BatchBalanceRecord[],
  ): Promise<BatchSyncResult> {
    const startedAt = new Date();
    let processed = 0;
    let failed = 0;
    const errors: BatchSyncResult['errors'] = [];

    for (const record of records) {
      try {
        // Ensure referenced Employee and Location exist (upsert placeholders)
        const employee = await this.ensureEmployee(record.employeeId);
        const location = await this.ensureLocation(record.locationId);

        let balance = await this.balanceRepo.findOne({
          where: {
            employeeId: employee.id,
            locationId: location.id,
          },
        });

        if (!balance) {
          // New balance from HCM
          balance = this.balanceRepo.create({
            employeeId: employee.id,
            locationId: location.id,
            totalDays: record.totalDays,
            usedDays: record.usedDays,
            pendingDays: 0,
            syncSource: 'hcm-batch',
            lastSyncedAt: new Date(),
          });
          balance.recomputeAvailable();
        } else {
          // Reconcile: HCM is authority for totalDays
          balance.totalDays = record.totalDays;
          // For usedDays, accept HCM value only if it's >= our local usedDays
          // (local might have more recent approvals not yet synced)
          if (record.usedDays > balance.usedDays) {
            balance.usedDays = record.usedDays;
          }
          balance.syncSource = 'hcm-batch';
          balance.lastSyncedAt = new Date();
          balance.recomputeAvailable();
        }

        await this.balanceRepo.save(balance);
        processed++;
      } catch (error) {
        failed++;
        errors.push({
          employeeId: record.employeeId,
          locationId: record.locationId,
          error: (error as Error).message,
        });
      }
    }

    // Log the sync
    const syncLog = this.syncLogRepo.create({
      syncType: SyncType.BATCH,
      direction: SyncDirection.INBOUND,
      status:
        failed === 0
          ? SyncStatus.SUCCESS
          : processed === 0
            ? SyncStatus.FAILURE
            : SyncStatus.PARTIAL,
      recordsProcessed: processed,
      recordsFailed: failed,
      errorDetails: errors.length > 0 ? JSON.stringify(errors) : undefined,
      triggeredBy: 'hcm-system',
      startedAt,
      completedAt: new Date(),
    });
    await this.syncLogRepo.save(syncLog);

    return { processed, failed, errors };
  }
}
