import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  CreateDateColumn,
  UpdateDateColumn,
  JoinColumn,
} from 'typeorm';
import { Employee } from './employee.entity';
import { Location } from './location.entity';

/** Lifecycle states of a time-off request, from creation through final disposition. */
export enum RequestStatus {
  PENDING = 'pending',
  APPROVED = 'approved',
  REJECTED = 'rejected',
  CANCELLED = 'cancelled',
  SYNCED = 'synced',
}

/** Tracks whether an approved request has been successfully synced to the external HCM. */
export enum HcmSyncStatus {
  PENDING_SYNC = 'pending_sync',
  SYNCED = 'synced',
  SYNC_FAILED = 'sync_failed',
  PENDING_VERIFICATION = 'pending_verification',
}

/**
 * Represents a single time-off request submitted by an employee.
 * Tracks the full lifecycle from creation through approval/rejection,
 * cancellation, and synchronization with the external HCM system.
 */
@Entity('time_off_requests')
export class TimeOffRequest {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  employeeId: string;

  @Column()
  locationId: string;

  @Column({ default: 'vacation' })
  type: string;

  @Column({ type: 'date' })
  startDate: string;

  @Column({ type: 'date' })
  endDate: string;

  @Column({ type: 'real' })
  numberOfDays: number;

  @Column({ type: 'varchar', default: RequestStatus.PENDING })
  status: RequestStatus;

  @Column({ nullable: true })
  reason: string;

  @Column({ nullable: true })
  reviewedBy: string;

  @Column({ nullable: true })
  reviewedAt: Date;

  @Column({ nullable: true })
  rejectionReason: string;

  /** Current synchronization status with the external HCM system. */
  @Column({ type: 'varchar', nullable: true })
  hcmSyncStatus: HcmSyncStatus;

  /** Error message from the last failed HCM sync attempt, if any. */
  @Column({ nullable: true })
  hcmSyncError: string;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;

  @ManyToOne(() => Employee, (employee) => employee.requests)
  @JoinColumn({ name: 'employeeId' })
  employee: Employee;

  @ManyToOne(() => Location)
  @JoinColumn({ name: 'locationId' })
  location: Location;
}
