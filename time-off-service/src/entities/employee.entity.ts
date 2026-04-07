import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  OneToMany,
} from 'typeorm';
import { TimeOffBalance } from './time-off-balance.entity';
import { TimeOffRequest } from './time-off-request.entity';

/**
 * Represents an employee synced from the external HCM system.
 * Serves as the owner of time-off balances and requests.
 */
@Entity('employees')
export class Employee {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** Identifier from the external HCM system, used for cross-system lookups. */
  @Column({ unique: true })
  externalId: string;

  @Column()
  firstName: string;

  @Column()
  lastName: string;

  @Column()
  email: string;

  /** UUID of the employee's direct manager, used for approval workflows. */
  @Column({ nullable: true })
  managerId: string;

  /** Whether the employee is currently active; inactive employees cannot create requests. */
  @Column({ default: true })
  isActive: boolean;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;

  @OneToMany(() => TimeOffBalance, (balance) => balance.employee)
  balances: TimeOffBalance[];

  @OneToMany(() => TimeOffRequest, (request) => request.employee)
  requests: TimeOffRequest[];
}
