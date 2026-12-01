import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsIn, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { ServiceType } from '../../../prisma/client.js';
import { EXTRA_SCHOOL_SERVICES } from '../case-flow.js';

/** An extra school run beside a GKS case under its contract (§3.11). */
export class OpenExtraSchoolDto {
  @ApiProperty({ enum: EXTRA_SCHOOL_SERVICES })
  @IsEnum(ServiceType)
  @IsIn(EXTRA_SCHOOL_SERVICES)
  serviceType!: ServiceType;

  /** Defaults to the GKS case's REGULAR-track choice. */
  @ApiPropertyOptional()
  @IsUUID()
  @IsOptional()
  universityId?: string;

  @ApiPropertyOptional()
  @IsUUID()
  @IsOptional()
  programId?: string;

  @ApiPropertyOptional()
  @IsString()
  @MaxLength(200)
  @IsOptional()
  major?: string;
}
