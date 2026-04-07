import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  CreateDateColumn,
  UpdateDateColumn,
  VersionColumn,
  Unique,
  JoinColumn,
} from 'typeorm';
import { Employee } from './employee.entity';
import { Location } from './location.entity';

/**
 * Tracks an employee's time-off balance at a specific location.
 * Uses the composite key (employeeId, locationId) as its unique business identity.
 * Maintains totalDays, usedDays, pendingDays, and a computed availableDays field.
 * Includes optimistic locking via a version column to prevent concurrent update conflicts.
 */
@Entity('time_off_balances')
@Unique(['employeeId', 'locationId'])
export class TimeOffBalance {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  employeeId: string;

  @Column()
  locationId: string;

  /** Total entitled days (sourced from HCM). */
  @Column({ type: 'real', default: 0 })
  totalDays: number;

  /** Days already consumed by approved/synced requests. */
  @Column({ type: 'real', default: 0 })
  usedDays: number;

  /** Days reserved by pending (not yet approved) requests. */
  @Column({ type: 'real', default: 0 })
  pendingDays: number;

  /** Computed field: totalDays - usedDays - pendingDays. Kept in sync via recomputeAvailable(). */
  @Column({ type: 'real', default: 0 })
  availableDays: number;

  /** Timestamp of the last successful sync with HCM. */
  @Column({ nullable: true })
  lastSyncedAt: Date;

  /** Origin of the last sync update (e.g., "hcm-realtime", "hcm-batch"). */
  @Column({ nullable: true })
  syncSource: string;

  @VersionColumn()
  version: number;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;

  @ManyToOne(() => Employee, (employee) => employee.balances)
  @JoinColumn({ name: 'employeeId' })
  employee: Employee;

  @ManyToOne(() => Location)
  @JoinColumn({ name: 'locationId' })
  location: Location;

  /** Recalculates availableDays from totalDays, usedDays, and pendingDays. Must be called after any mutation. */
  recomputeAvailable(): void {
    this.availableDays = this.totalDays - this.usedDays - this.pendingDays;
  }
}
