import {
  Controller,
  Get,
  Post,
  Param,
  Body,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiParam, ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { HcmStore } from './hcm.store';

/** DTO for filing a time-off request in the mock HCM. */
class FileTimeOffDto {
  @ApiProperty({ example: 'emp-123' }) employeeId: string;
  @ApiProperty({ example: 'loc-1' }) locationId: string;
  @ApiProperty({ example: 'vacation' }) type: string;
  @ApiProperty({ example: '2026-05-01' }) startDate: string;
  @ApiProperty({ example: '2026-05-05' }) endDate: string;
  @ApiProperty({ example: 3 }) numberOfDays: number;
}

/** DTO representing a single balance record in a batch operation. */
class BatchBalanceItem {
  @ApiProperty({ example: 'emp-123' }) employeeId: string;
  @ApiProperty({ example: 'loc-1' }) locationId: string;
  @ApiProperty({ example: 20 }) totalDays: number;
  @ApiProperty({ example: 5 }) usedDays: number;
}

/** DTO wrapping an array of balance records for batch operations. */
class BatchBalancesDto {
  @ApiProperty({ type: [BatchBalanceItem] }) balances: BatchBalanceItem[];
}

/** DTO for the test setup endpoint that seeds initial balance data. */
class SetupTestDataDto {
  @ApiProperty({ type: [BatchBalanceItem] }) balances: BatchBalanceItem[];
}

/** DTO for toggling chaos mode (random failure simulation). */
class ChaosDto {
  @ApiProperty({ example: true }) enabled: boolean;
  @ApiPropertyOptional({ example: 0.2 }) rate?: number;
}

/** DTO for simulating a work anniversary bonus. */
class AnniversaryDto {
  @ApiProperty({ example: 'emp-123' }) employeeId: string;
  @ApiProperty({ example: 'loc-1' }) locationId: string;
  @ApiProperty({ example: 5 }) bonusDays: number;
}

/** DTO for simulating an annual balance refresh. */
class AnnualRefreshDto {
  @ApiProperty({ example: 'emp-123' }) employeeId: string;
  @ApiProperty({ example: 'loc-1' }) locationId: string;
  @ApiProperty({ example: 20 }) newTotalDays: number;
}

/**
 * REST controller for the mock HCM server.
 * Exposes endpoints that simulate the external HCM system's API,
 * including realtime balance queries, time-off filing, batch operations,
 * and test helper endpoints for setup, reset, chaos mode, and event simulation.
 */
@ApiTags('hcm')
@Controller('hcm')
export class HcmController {
  constructor(private readonly store: HcmStore) {}

  /**
   * Returns the realtime balance for an employee at a location.
   * Subject to chaos mode failures when enabled.
   * @param employeeId - Employee identifier
   * @param locationId - Location identifier
   * @returns The HcmBalance record
   * @throws {HttpException} 500 if chaos mode triggers, 404 if balance not found
   */
  @Get('balances/:employeeId/:locationId')
  @ApiOperation({ summary: 'Get realtime balance from HCM' })
  @ApiParam({ name: 'employeeId', example: 'emp-123' })
  @ApiParam({ name: 'locationId', example: 'loc-1' })
  getBalance(
    @Param('employeeId') employeeId: string,
    @Param('locationId') locationId: string,
  ) {
    if (this.store.shouldFail()) {
      throw new HttpException(
        'HCM internal error (chaos mode)',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }

    const balance = this.store.getBalance(employeeId, locationId);
    if (!balance) {
      throw new HttpException('Balance not found', HttpStatus.NOT_FOUND);
    }
    return balance;
  }

  /**
   * Files a time-off request in the mock HCM, deducting from the employee's balance.
   * Subject to chaos mode failures when enabled.
   * @param body - Time-off filing details
   * @returns Success confirmation
   * @throws {HttpException} 500 if chaos mode triggers, 400 if balance insufficient or not found
   */
  @Post('time-off')
  @ApiOperation({ summary: 'File time-off in HCM' })
  fileTimeOff(@Body() body: FileTimeOffDto) {
    if (this.store.shouldFail()) {
      throw new HttpException(
        'HCM internal error (chaos mode)',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }

    const result = this.store.fileTimeOff(
      body.employeeId,
      body.locationId,
      body.type,
      body.startDate,
      body.endDate,
      body.numberOfDays,
    );

    if (!result.success) {
      throw new HttpException(result.error ?? 'Bad request', HttpStatus.BAD_REQUEST);
    }

    return { status: 'ok', message: 'Time-off filed successfully' };
  }

  /**
   * Loads a batch of balance records into the mock HCM store.
   * @param body - Batch of balance records to upsert
   * @returns Confirmation with the count of records loaded
   */
  @Post('balances/batch')
  @ApiOperation({ summary: 'Push batch balances to HCM store' })
  batchBalances(@Body() body: BatchBalancesDto) {
    for (const b of body.balances) {
      this.store.setBalance(b);
    }
    return { status: 'ok', count: body.balances.length };
  }

  // --- Test helper endpoints ---

  /**
   * Resets the store and seeds it with the provided balance data.
   * Used for test setup to establish a known starting state.
   * @param body - Initial balance records to seed
   * @returns Confirmation status
   */
  @ApiTags('test')
  @Post('_test/setup')
  @ApiOperation({ summary: 'Setup test data (reset + seed balances)' })
  setupTestData(@Body() body: SetupTestDataDto) {
    this.store.reset();
    for (const b of body.balances) {
      this.store.setBalance(b);
    }
    return { status: 'ok' };
  }

  /**
   * Clears all data from the mock HCM store.
   * @returns Confirmation status
   */
  @ApiTags('test')
  @Post('_test/reset')
  @ApiOperation({ summary: 'Reset all HCM store data' })
  reset() {
    this.store.reset();
    return { status: 'ok' };
  }

  /**
   * Enables or disables chaos mode, which makes HCM endpoints randomly fail.
   * @param body - Chaos mode settings (enabled flag and optional failure rate)
   * @returns Confirmation with current chaos mode state
   */
  @ApiTags('test')
  @Post('_test/chaos')
  @ApiOperation({ summary: 'Toggle chaos mode (random failures)' })
  setChaos(@Body() body: ChaosDto) {
    this.store.setChaosMode(body.enabled, body.rate);
    return { status: 'ok', chaosMode: body.enabled };
  }

  /**
   * Simulates a work anniversary bonus by adding days to an employee's balance.
   * Models HCM-side changes that occur independently of this service.
   * @param body - Employee/location identifiers and bonus days to add
   * @returns Confirmation status
   * @throws {HttpException} 404 if the balance is not found
   */
  @ApiTags('test')
  @Post('_test/simulate/anniversary')
  @ApiOperation({ summary: 'Simulate work anniversary bonus days' })
  simulateAnniversary(@Body() body: AnniversaryDto) {
    const result = this.store.simulateAnniversaryBonus(
      body.employeeId,
      body.locationId,
      body.bonusDays,
    );
    if (!result) {
      throw new HttpException('Balance not found', HttpStatus.NOT_FOUND);
    }
    return { status: 'ok' };
  }

  /**
   * Simulates an annual balance refresh, resetting used days and setting new entitlement.
   * Models the yearly renewal that happens within the HCM system.
   * @param body - Employee/location identifiers and new total days
   * @returns Confirmation status
   * @throws {HttpException} 404 if the balance is not found
   */
  @ApiTags('test')
  @Post('_test/simulate/annual-refresh')
  @ApiOperation({ summary: 'Simulate annual balance refresh' })
  simulateAnnualRefresh(@Body() body: AnnualRefreshDto) {
    const result = this.store.simulateAnnualRefresh(
      body.employeeId,
      body.locationId,
      body.newTotalDays,
    );
    if (!result) {
      throw new HttpException('Balance not found', HttpStatus.NOT_FOUND);
    }
    return { status: 'ok' };
  }
}
