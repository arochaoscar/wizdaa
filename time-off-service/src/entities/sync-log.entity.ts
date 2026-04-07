import { Entity, PrimaryGeneratedColumn, Column } from 'typeorm';

/** Classification of the synchronization mechanism used. */
export enum SyncType {
  REALTIME = 'realtime',
  BATCH = 'batch',
  RECONCILIATION = 'reconciliation',
}

/** Whether data flowed from HCM into this service (inbound) or vice versa (outbound). */
export enum SyncDirection {
  INBOUND = 'inbound',
  OUTBOUND = 'outbound',
}

/** Outcome of a sync operation. PARTIAL indicates some records succeeded while others failed. */
export enum SyncStatus {
  SUCCESS = 'success',
  FAILURE = 'failure',
  PARTIAL = 'partial',
}

/**
 * Audit trail entity for all synchronization operations with the HCM system.
 * Records sync type, direction, status, and processing statistics.
 */
@Entity('sync_logs')
export class SyncLog {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar' })
  syncType: SyncType;

  @Column({ type: 'varchar' })
  direction: SyncDirection;

  @Column({ type: 'varchar' })
  status: SyncStatus;

  @Column({ default: 0 })
  recordsProcessed: number;

  @Column({ default: 0 })
  recordsFailed: number;

  @Column({ type: 'text', nullable: true })
  errorDetails: string;

  @Column({ nullable: true })
  triggeredBy: string;

  @Column({ type: 'text', nullable: true })
  details: string;

  @Column()
  startedAt: Date;

  @Column({ nullable: true })
  completedAt: Date;
}
