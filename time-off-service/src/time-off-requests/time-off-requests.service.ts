import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, Not, In } from 'typeorm';
import {
  TimeOffRequest,
  RequestStatus,
  HcmSyncStatus,
  Employee,
  Location,
} from '../entities';
import { BalancesService } from '../balances/balances.service';
import { CreateTimeOffRequestDto } from './dto/create-time-off-request.dto';

/**
 * Handles the full lifecycle of employee time-off requests.
 * Manages state transitions (pending, approved, rejected, cancelled),
 * validates balance sufficiency defensively, and coordinates with
 * BalancesService to maintain balance integrity.
 */
@Injectable()
export class TimeOffRequestsService {
  constructor(
    @InjectRepository(TimeOffRequest)
    private readonly requestRepo: Repository<TimeOffRequest>,
    @InjectRepository(Employee)
    private readonly employeeRepo: Repository<Employee>,
    @InjectRepository(Location)
    private readonly locationRepo: Repository<Location>,
    private readonly balancesService: BalancesService,
  ) {}

  /**
   * Creates a new time-off request after validating the employee, location,
   * date range, overlap constraints, and available balance.
   * Reserves pending days on the balance upon successful creation.
   * @param dto - Request creation payload with employee, location, dates, and optional reason
   * @returns The newly created TimeOffRequest entity in PENDING status
   * @throws {NotFoundException} If the employee is not found or inactive, or location not found
   * @throws {BadRequestException} If startDate is after endDate or balance is insufficient
   * @throws {ConflictException} If an overlapping active request exists for the same employee
   */
  async create(dto: CreateTimeOffRequestDto): Promise<TimeOffRequest> {
    const employee = await this.employeeRepo.findOne({
      where: { id: dto.employeeId },
    });
    if (!employee || !employee.isActive) {
      throw new NotFoundException('Employee not found or inactive');
    }

    const location = await this.locationRepo.findOne({
      where: { id: dto.locationId },
    });
    if (!location) {
      throw new NotFoundException('Location not found');
    }

    if (dto.startDate > dto.endDate) {
      throw new BadRequestException('startDate must be before or equal to endDate');
    }

    const numberOfDays = dto.numberOfDays ?? this.calculateBusinessDays(dto.startDate, dto.endDate);

    // Check for overlapping requests
    const overlapping = await this.findOverlapping(
      dto.employeeId,
      dto.startDate,
      dto.endDate,
    );
    if (overlapping.length > 0) {
      throw new ConflictException('Overlapping time-off request exists');
    }

    // Local balance check
    const balance = await this.balancesService.findOne(
      dto.employeeId,
      dto.locationId,
    );
    if (numberOfDays > balance.availableDays) {
      throw new BadRequestException(
        `Insufficient balance: requested ${numberOfDays} days, available ${balance.availableDays}`,
      );
    }

    // Reserve pending days
    await this.balancesService.reservePending(
      dto.employeeId,
      dto.locationId,
      numberOfDays,
    );

    const request = this.requestRepo.create({
      employeeId: dto.employeeId,
      locationId: dto.locationId,
      type: dto.type ?? 'vacation',
      startDate: dto.startDate,
      endDate: dto.endDate,
      numberOfDays,
      status: RequestStatus.PENDING,
      reason: dto.reason,
    });

    return this.requestRepo.save(request);
  }

  /**
   * Retrieves a single time-off request by ID with employee and location relations.
   * @param id - UUID of the time-off request
   * @returns The TimeOffRequest entity
   * @throws {NotFoundException} If the request does not exist
   */
  async findOne(id: string): Promise<TimeOffRequest> {
    const request = await this.requestRepo.findOne({
      where: { id },
      relations: ['employee', 'location'],
    });
    if (!request) {
      throw new NotFoundException(`Time-off request ${id} not found`);
    }
    return request;
  }

  /**
   * Lists time-off requests with optional filtering by employee and/or status.
   * @param employeeId - Optional UUID to filter by employee
   * @param status - Optional status string to filter by request status
   * @returns Array of matching TimeOffRequest entities
   */
  async findAll(
    employeeId?: string,
    status?: string,
  ): Promise<TimeOffRequest[]> {
    const where: Record<string, unknown> = {};
    if (employeeId) where.employeeId = employeeId;
    if (status) where.status = status;
    return this.requestRepo.find({ where, relations: ['employee', 'location'] });
  }

  /**
   * Approves a pending time-off request after re-validating local balance.
   * Moves reserved days from pending to used and marks the request for HCM sync.
   * @param id - UUID of the time-off request to approve
   * @returns The approved TimeOffRequest entity
   * @throws {NotFoundException} If the request does not exist
   * @throws {ConflictException} If the request is not in PENDING status
   * @throws {BadRequestException} If balance is insufficient after re-validation
   */
  async approve(id: string): Promise<TimeOffRequest> {
    const request = await this.findOne(id);

    if (request.status !== RequestStatus.PENDING) {
      throw new ConflictException(
        `Cannot approve request in status ${request.status}`,
      );
    }

    // Re-validate local balance
    const balance = await this.balancesService.findOne(
      request.employeeId,
      request.locationId,
    );
    // availableDays already accounts for pendingDays, so we check against 0
    // since this request's days are already in pendingDays
    if (balance.availableDays < 0) {
      throw new BadRequestException('Insufficient balance after re-validation');
    }

    // Move from pending to used
    await this.balancesService.confirmUsage(
      request.employeeId,
      request.locationId,
      request.numberOfDays,
    );

    request.status = RequestStatus.APPROVED;
    request.reviewedAt = new Date();
    request.hcmSyncStatus = HcmSyncStatus.PENDING_SYNC;

    return this.requestRepo.save(request);
  }

  /**
   * Rejects a pending time-off request and releases the reserved pending days.
   * @param id - UUID of the time-off request to reject
   * @param reason - Optional rejection reason provided by the manager
   * @returns The rejected TimeOffRequest entity
   * @throws {NotFoundException} If the request does not exist
   * @throws {ConflictException} If the request is not in PENDING status
   */
  async reject(id: string, reason?: string): Promise<TimeOffRequest> {
    const request = await this.findOne(id);

    if (request.status !== RequestStatus.PENDING) {
      throw new ConflictException(
        `Cannot reject request in status ${request.status}`,
      );
    }

    // Release pending days
    await this.balancesService.releasePending(
      request.employeeId,
      request.locationId,
      request.numberOfDays,
    );

    request.status = RequestStatus.REJECTED;
    request.rejectionReason = reason ?? '';
    request.reviewedAt = new Date();

    return this.requestRepo.save(request);
  }

  /**
   * Cancels a pending or approved time-off request.
   * Releases pending days if the request was pending, or reverses used days
   * if the request was already approved.
   * @param id - UUID of the time-off request to cancel
   * @returns The cancelled TimeOffRequest entity
   * @throws {NotFoundException} If the request does not exist
   * @throws {ConflictException} If the request is not in PENDING or APPROVED status
   */
  async cancel(id: string): Promise<TimeOffRequest> {
    const request = await this.findOne(id);

    if (
      request.status !== RequestStatus.PENDING &&
      request.status !== RequestStatus.APPROVED
    ) {
      throw new ConflictException(
        `Cannot cancel request in status ${request.status}`,
      );
    }

    if (request.status === RequestStatus.PENDING) {
      await this.balancesService.releasePending(
        request.employeeId,
        request.locationId,
        request.numberOfDays,
      );
    } else if (request.status === RequestStatus.APPROVED) {
      await this.balancesService.reverseUsage(
        request.employeeId,
        request.locationId,
        request.numberOfDays,
      );
    }

    request.status = RequestStatus.CANCELLED;
    return this.requestRepo.save(request);
  }

  /**
   * Finds existing active requests that overlap with the given date range for an employee.
   * Only considers requests in PENDING, APPROVED, or SYNCED status.
   */
  private async findOverlapping(
    employeeId: string,
    startDate: string,
    endDate: string,
  ): Promise<TimeOffRequest[]> {
    return this.requestRepo
      .createQueryBuilder('r')
      .where('r.employeeId = :employeeId', { employeeId })
      .andWhere('r.status IN (:...statuses)', {
        statuses: [RequestStatus.PENDING, RequestStatus.APPROVED, RequestStatus.SYNCED],
      })
      .andWhere('r.startDate <= :endDate', { endDate })
      .andWhere('r.endDate >= :startDate', { startDate })
      .getMany();
  }

  /**
   * Calculates the number of business days (Mon-Fri) between two dates, inclusive.
   */
  private calculateBusinessDays(startDate: string, endDate: string): number {
    const start = new Date(startDate);
    const end = new Date(endDate);
    let count = 0;
    const current = new Date(start);
    while (current <= end) {
      const day = current.getDay();
      if (day !== 0 && day !== 6) count++;
      current.setDate(current.getDate() + 1);
    }
    return count;
  }
}
