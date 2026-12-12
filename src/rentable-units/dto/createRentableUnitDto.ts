import { IsDateString, ValidateIf, IsBoolean, MaxLength, IsEnum, IsNotEmpty, IsNumber, IsOptional, IsString, IsUUID, Min } from 'class-validator';
import { Type } from 'class-transformer';

export enum UnitTypeDto {
  GUEST_HOUSE = 'guest_house',
  COWORK_SPACE = 'cowork_space',
  EVENT_HALL = 'event_hall',
  ROOM = 'room',
  APARTMENT = 'apartment',
  STUDIO = 'studio',
  HOTEL_ROOM = 'hotel_room',
}

export enum PricingModelDto {
  HOURLY = 'hourly',
  HALF_DAY = 'half_day',
  DAILY = 'daily',
  NIGHTLY = 'nightly',
  MONTHLY = 'monthly',
}

export enum UnitStatusDto {
  AVAILABLE = 'available',
  MAINTENANCE = 'maintenance',
}

export class CreateRentableUnitDto {
  @IsUUID()
  propertyId: string;

  @IsString()
  @IsNotEmpty()
  name: string;

  @IsEnum(UnitTypeDto)
  unitType: UnitTypeDto;

  @IsEnum(PricingModelDto)
  pricingModel: PricingModelDto;

  @IsNumber()
  @Min(0)
  @Type(() => Number)
  priceAmount: number;

  @IsNumber()
  @Min(1)
  @Type(() => Number)
  capacity: number;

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
