import { IsBoolean, IsNotEmpty, IsNumber, IsOptional, IsString, Max, Min } from 'class-validator';
import { Type } from 'class-transformer';

/**
 * Partial update of a property. `propertyType` is not editable: units are
 * validated against it (a hotel holds hotel rooms), so changing it would
 * silently invalidate existing units.
 */
export class UpdatePropertyDto {
  @IsString()
  @IsNotEmpty()
  @IsOptional()
  name?: string;

  @IsString()
  @IsOptional()
  description?: string;

  @IsString()
  @IsNotEmpty()
  @IsOptional()
  city?: string;

  @IsString()
  @IsNotEmpty()
  @IsOptional()
  town?: string;

  @IsString()
  @IsNotEmpty()
  @IsOptional()
  area?: string;

  @IsString()
  @IsOptional()
  street?: string;

  @IsNumber()
  @IsOptional()
  @Min(-90)
  @Max(90)
  @Type(() => Number)
  lat?: number;

  @IsNumber()
  @IsOptional()
  @Min(-180)
  @Max(180)
  @Type(() => Number)
  lng?: number;

  @IsNumber()
  @IsOptional()
  @Min(1)
  @Max(5)
  @Type(() => Number)
  starRating?: number;

  @IsBoolean() @IsOptional() hasParking?: boolean;
  @IsBoolean() @IsOptional() hasWifi?: boolean;
  @IsBoolean() @IsOptional() hasPool?: boolean;
  @IsBoolean() @IsOptional() nearRoad?: boolean;
  @IsBoolean() @IsOptional() hasSecurity?: boolean;
  @IsBoolean() @IsOptional() hasElevator?: boolean;
  @IsBoolean() @IsOptional() hasGenerator?: boolean;
  @IsBoolean() @IsOptional() hasWater?: boolean;
  @IsBoolean() @IsOptional() petFriendly?: boolean;
}
