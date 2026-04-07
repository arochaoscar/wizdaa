import { IsOptional, IsString } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';

/** DTO for rejecting a time-off request, carrying an optional manager-provided reason. */
export class RejectTimeOffRequestDto {
  @ApiPropertyOptional({ example: 'Team coverage insufficient' })
  @IsOptional()
  @IsString()
  reason?: string;
}
