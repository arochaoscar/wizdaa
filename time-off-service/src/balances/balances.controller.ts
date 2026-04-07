import { Controller, Get, Put, Param } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiParam } from '@nestjs/swagger';
import { BalancesService } from './balances.service';

/**
 * REST controller for employee time-off balance operations.
 * Exposes endpoints to query balances and trigger HCM synchronization.
 */
@ApiTags('balances')
@Controller('balances')
export class BalancesController {
  constructor(private readonly balancesService: BalancesService) {}

  /**
   * Returns all time-off balances for an employee across all locations.
   * @param employeeId - UUID of the employee
   * @returns Object with employeeId and array of balance summaries
   */
  @Get(':employeeId')
  @ApiOperation({ summary: 'Get all balances for an employee' })
  @ApiParam({ name: 'employeeId', example: 'emp-123' })
  findByEmployee(@Param('employeeId') employeeId: string) {
    return this.balancesService.findByEmployee(employeeId);
  }

  /**
   * Returns a specific balance for an employee at a given location.
   * @param employeeId - UUID of the employee
   * @param locationId - UUID of the location
   * @returns The TimeOffBalance entity for the given employee-location pair
   */
  @Get(':employeeId/:locationId')
  @ApiOperation({ summary: 'Get specific balance for employee at location' })
  @ApiParam({ name: 'employeeId', example: 'emp-123' })
  @ApiParam({ name: 'locationId', example: 'loc-1' })
  findOne(
    @Param('employeeId') employeeId: string,
    @Param('locationId') locationId: string,
  ) {
    return this.balancesService.findOne(employeeId, locationId);
  }

  /**
   * Triggers a manual balance synchronization with the external HCM system.
   * @returns Status object indicating sync has started
   */
  @Put('sync')
  @ApiOperation({ summary: 'Trigger manual sync with HCM' })
  triggerSync() {
    return this.balancesService.triggerSync();
  }
}
