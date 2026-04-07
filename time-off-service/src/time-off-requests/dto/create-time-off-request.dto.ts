import { IsNotEmpty, IsString, IsDateString, IsOptional, IsNumber, Min } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

/**
 * Validated DTO for creating a new time-off request.
 * Requires employee, location, and date range. Type and numberOfDays are optional,
 * defaulting to "vacation" and auto-calculated business days respectively.
 */
export class CreateTimeOffRequestDto {
  @ApiProperty({ example: 'emp-123' })
  @IsNotEmpty()
  @IsString()
  employeeId: string;

  @ApiProperty({ example: 'loc-1' })
  @IsNotEmpty()
  @IsString()
  locationId: string;

  @ApiPropertyOptional({ example: 'vacation', default: 'vacation' })
  @IsOptional()
  @IsString()
  type?: string;

  @ApiProperty({ example: '2026-05-01' })
  @IsNotEmpty()
  @IsDateString()
  startDate: string;

  @ApiProperty({ example: '2026-05-05' })
  @IsNotEmpty()
  @IsDateString()
  endDate: string;

  @ApiPropertyOptional({ example: 3, description: 'If omitted, calculated as business days' })
  @IsOptional()
  @IsNumber()
  @Min(0.5)
  numberOfDays?: number;

  @ApiPropertyOptional({ example: 'Family trip' })
  @IsOptional()
  @IsString()
  reason?: string;
}
