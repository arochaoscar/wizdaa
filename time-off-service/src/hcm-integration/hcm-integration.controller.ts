import { Controller, Post, Body } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiProperty } from '@nestjs/swagger';
import { IsArray, IsNotEmpty, IsNumber, IsString, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import {
  ReconciliationService,
  BatchBalanceRecord,
} from './reconciliation.service';

/** Validated DTO representing a single balance record in a batch sync payload. */
class BatchBalanceItem {
  @ApiProperty({ example: 'emp-123' })
  @IsNotEmpty()
  @IsString()
  employeeId: string;

  @ApiProperty({ example: 'loc-1' })
  @IsNotEmpty()
  @IsString()
  locationId: string;

  @ApiProperty({ example: 20 })
  @IsNumber()
  totalDays: number;

  @ApiProperty({ example: 5 })
  @IsNumber()
  usedDays: number;
}

/** Validated DTO wrapping an array of balance records for batch sync. */
class BatchSyncDto {
  @ApiProperty({ type: [BatchBalanceItem] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => BatchBalanceItem)
  balances: BatchBalanceRecord[];
}

/**
 * REST controller for inbound HCM integration endpoints.
 * Receives batch balance sync pushes from the external HCM system.
 */
@ApiTags('hcm')
@Controller('hcm')
export class HcmIntegrationController {
  constructor(
    private readonly reconciliationService: ReconciliationService,
  ) {}

  /**
   * Receives a batch of balance records from HCM and reconciles them
   * against local state. Creates new balances or updates existing ones.
   * @param dto - Batch sync payload containing an array of balance records
   * @returns BatchSyncResult summary of processed/failed records
   */
  @Post('balances/batch')
  @ApiOperation({ summary: 'Receive batch balance sync from HCM' })
  batchSync(@Body() dto: BatchSyncDto) {
    return this.reconciliationService.processBatchSync(dto.balances);
  }
}
