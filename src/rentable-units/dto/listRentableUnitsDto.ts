import { Type } from 'class-transformer';
import { IsEnum, IsNumber, IsOptional, IsString, IsUUID, MaxLength, Min } from 'class-validator';
import { PaginationDto } from '../../common/dto/pagination.dto.js';
import { PricingModelDto, UnitTypeDto } from './createRentableUnitDto.js';

/**
 * Public unit search. One DTO for every query key: the global ValidationPipe
 * runs with forbidNonWhitelisted, so validating `@Query()` against
 * PaginationDto alone rejected any filter with a 400.
 */
export class ListRentableUnitsDto extends PaginationDto {
  @IsUUID()
  @IsOptional()
  propertyId?: string;

  @IsEnum(UnitTypeDto)
  @IsOptional()
  unitType?: UnitTypeDto;

  @IsEnum(PricingModelDto)
  @IsOptional()
  pricingModel?: PricingModelDto;

  @IsNumber()
  @Min(0)
  @Type(() => Number)
  @IsOptional()
  minPrice?: number;

  @IsNumber()
  @Min(0)
  @Type(() => Number)
  @IsOptional()
  maxPrice?: number;

  @IsString()
  @MaxLength(80)
  @IsOptional()
  city?: string;
}
