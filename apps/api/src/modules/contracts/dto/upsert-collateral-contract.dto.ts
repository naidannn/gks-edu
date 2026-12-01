import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsDateString, IsIn, IsInt, IsNumber, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

/**
 * The form posts multipart (the scan rides along), so every value arrives as a
 * string. An empty string means "clear it" and becomes null; a field left out
 * of the body is left as it was.
 */
const emptyToNull = ({ value }: { value: unknown }) => (value === '' ? null : value);
const trimmedOrNull = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
};

export const COLLATERAL_CURRENCIES = ['USD', 'KRW', 'MNT', 'EUR', 'CNY'] as const;

export class UpsertCollateralContractDto {
  @ApiPropertyOptional()
  @Transform(({ value }) => value === 'true' || value === true)
  @IsBoolean()
  @IsOptional()
  isSigned?: boolean;

  @ApiPropertyOptional({ description: 'The day the pledge is signed; empty clears it' })
  @Transform(emptyToNull)
  @IsDateString()
  @IsOptional()
  startDate?: string | null;

  @ApiPropertyOptional()
  @Transform(emptyToNull)
  @IsDateString()
  @IsOptional()
  endDate?: string | null;

  // ─── What the printed pledge contract needs (1C-46) ────────────────────────

  @ApiPropertyOptional()
  @Transform(trimmedOrNull)
  @IsString()
  @MaxLength(100)
  @IsOptional()
  pledgorLastName?: string | null;

  @ApiPropertyOptional()
  @Transform(trimmedOrNull)
  @IsString()
  @MaxLength(100)
  @IsOptional()
  pledgorFirstName?: string | null;

  @ApiPropertyOptional()
  @Transform(trimmedOrNull)
  @IsString()
  @MaxLength(20)
  @IsOptional()
  pledgorRegister?: string | null;

  @ApiPropertyOptional()
  @Transform(trimmedOrNull)
  @IsString()
  @MaxLength(500)
  @IsOptional()
  pledgorAddress?: string | null;

  @ApiPropertyOptional()
  @Transform(trimmedOrNull)
  @IsString()
  @MaxLength(60)
  @IsOptional()
  pledgorPhone?: string | null;

  @ApiPropertyOptional()
  @Transform(trimmedOrNull)
  @IsString()
  @MaxLength(200)
  @IsOptional()
  pledgorEmail?: string | null;

  @ApiPropertyOptional({ description: 'The obligation the property secures, in `securedCurrency`' })
  @Transform(({ value }) => (value === '' ? null : value === null || value === undefined ? value : Number(value)))
  @IsNumber()
  @Min(0)
  @IsOptional()
  securedAmount?: number | null;

  @ApiPropertyOptional({ enum: COLLATERAL_CURRENCIES })
  @IsIn(COLLATERAL_CURRENCIES)
  @IsOptional()
  securedCurrency?: string;

  @ApiPropertyOptional({ description: 'JSON array of §2.1 table rows' })
  @IsString()
  @MaxLength(20_000)
  @IsOptional()
  assets?: string;

  @ApiPropertyOptional({ description: '§2.2 — true/false, or empty for "circle by hand"' })
  @Transform(({ value }) => (value === 'true' || value === true ? true : value === 'false' || value === false ? false : null))
  @IsBoolean()
  @IsOptional()
  pledgeCertificate?: boolean | null;

  @ApiPropertyOptional()
  @Transform(({ value }) => (value === '' || value === undefined ? undefined : Number(value)))
  @IsInt()
  @Min(1)
  @Max(10)
  @IsOptional()
  copies?: number;

  @ApiPropertyOptional({ description: 'The day the pledge was released; empty clears it' })
  @Transform(emptyToNull)
  @IsDateString()
  @IsOptional()
  releasedAt?: string | null;
}
