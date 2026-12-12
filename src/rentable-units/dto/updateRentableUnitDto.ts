import { IsDateString, ValidateIf, IsBoolean, MaxLength, IsEnum, IsNumber, IsOptional, IsString, Min } from 'class-validator';
import { Type } from 'class-transformer';
import { PricingModelDto, UnitStatusDto, UnitTypeDto } from './createRentableUnitDto.js';

export class UpdateRentableUnitDto {
  @IsString()
  @IsOptional()
  name?: string;

  @IsEnum(UnitTypeDto)
  @IsOptional()
  unitType?: UnitTypeDto;

  @IsEnum(PricingModelDto)
  @IsOptional()
  pricingModel?: PricingModelDto;

  @IsNumber()
  @IsOptional()
  @Min(0)
  @Type(() => Number)
  priceAmount?: number;

  @IsNumber()
  @IsOptional()
  @Min(1)
  @Type(() => Number)
  capacity?: number;

  @IsNumber()
  @IsOptional()
  @Min(0)
  @Type(() => Number)
  bedrooms?: number;

  @IsNumber()
  @IsOptional()
  @Min(0)
  @Type(() => Number)
  bathrooms?: number;

  @IsNumber()
  @IsOptional()
  @Min(0)
  @Type(() => Number)
  areaSqm?: number;

  @IsEnum(UnitStatusDto)
  @IsOptional()
  status?: UnitStatusDto;

  /** What the unit is like, e.g. "Sea view, balcony, quiet floor". */
  @IsString()
  @IsOptional()
  @MaxLength(1000)
  description?: string;

  /** The beds, e.g. "1 king bed". */
  @IsString()
  @IsOptional()
  @MaxLength(100)
  beds?: string;

  @IsBoolean()
  @IsOptional()
  furnished?: boolean;

  /** The day the unit can be moved into (YYYY-MM-DD); null clears it. */
  @ValidateIf((o) => o.availableFrom !== null)
  @IsOptional()
  @IsDateString()
  availableFrom?: string | null;
}
