import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Body,
  Query,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiParam, ApiQuery } from '@nestjs/swagger';
import { TimeOffRequestsService } from './time-off-requests.service';
import { CreateTimeOffRequestDto } from './dto/create-time-off-request.dto';
import { RejectTimeOffRequestDto } from './dto/reject-time-off-request.dto';

/**
 * REST controller for time-off request lifecycle operations.
 * Supports creation, retrieval, approval, rejection, and cancellation of requests.
 */
@ApiTags('time-off-requests')
@Controller('time-off-requests')
export class TimeOffRequestsController {
  constructor(private readonly requestsService: TimeOffRequestsService) {}

  /**
   * Creates a new time-off request with balance validation.
   * @param dto - Request creation payload
   * @returns The newly created TimeOffRequest entity
   */
  @Post()
  @ApiOperation({ summary: 'Create a new time-off request' })
  create(@Body() dto: CreateTimeOffRequestDto) {
    return this.requestsService.create(dto);
  }

  /**
   * Retrieves a single time-off request by its UUID.
   * @param id - UUID of the time-off request
   * @returns The TimeOffRequest entity with employee and location relations
   */
  @Get(':id')
  @ApiOperation({ summary: 'Get a time-off request by ID' })
  @ApiParam({ name: 'id', example: 'uuid-here' })
  findOne(@Param('id') id: string) {
    return this.requestsService.findOne(id);
  }

  /**
   * Lists time-off requests, optionally filtered by employee and/or status.
   * @param employeeId - Optional UUID to filter by employee
   * @param status - Optional status to filter results
   * @returns Array of matching TimeOffRequest entities
   */
  @Get()
  @ApiOperation({ summary: 'List time-off requests with optional filters' })
  @ApiQuery({ name: 'employeeId', required: false })
  @ApiQuery({ name: 'status', required: false, enum: ['pending', 'approved', 'rejected', 'cancelled', 'synced'] })
  findAll(
    @Query('employeeId') employeeId?: string,
    @Query('status') status?: string,
  ) {
    return this.requestsService.findAll(employeeId, status);
  }

  /**
   * Approves a pending time-off request (manager action).
   * Re-validates balance sufficiency before confirming.
   * @param id - UUID of the request to approve
   * @returns The approved TimeOffRequest entity
   */
  @Patch(':id/approve')
  @ApiOperation({ summary: 'Approve a pending request (manager)' })
  @ApiParam({ name: 'id' })
  approve(@Param('id') id: string) {
    return this.requestsService.approve(id);
  }

  /**
   * Rejects a pending time-off request with an optional reason (manager action).
   * Releases the reserved pending balance days.
   * @param id - UUID of the request to reject
   * @param dto - Optional rejection reason
   * @returns The rejected TimeOffRequest entity
   */
  @Patch(':id/reject')
  @ApiOperation({ summary: 'Reject a pending request (manager)' })
  @ApiParam({ name: 'id' })
  reject(@Param('id') id: string, @Body() dto: RejectTimeOffRequestDto) {
    return this.requestsService.reject(id, dto.reason);
  }

  /**
   * Cancels a pending or approved time-off request and restores the balance.
   * @param id - UUID of the request to cancel
   * @returns The cancelled TimeOffRequest entity
   */
  @Delete(':id')
  @ApiOperation({ summary: 'Cancel a pending or approved request' })
  @ApiParam({ name: 'id' })
  cancel(@Param('id') id: string) {
    return this.requestsService.cancel(id);
  }
}
