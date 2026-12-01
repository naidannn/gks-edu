import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';

export class StepBackCaseDto {
  @ApiPropertyOptional({ description: 'Why the last move is being undone' })
  @IsString()
  @MaxLength(500)
  @IsOptional()
  reason?: string;
}
