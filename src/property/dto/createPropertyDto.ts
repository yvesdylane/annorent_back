import { IsBoolean, IsEnum, IsNotEmpty, IsNumber, IsOptional, IsString, Max, Min } from 'class-validator';
import { Type } from 'class-transformer';

export enum PropertyTypeDto {
  BUILDING = 'building',
  HOTEL = 'hotel',
}

export class CreatePropertyDto {
  @IsEnum(PropertyTypeDto)
  propertyType: PropertyTypeDto;

  @IsString()
  @IsNotEmpty()
  name: string;

  @IsString()
  @IsOptional()
  description?: string;

  @IsString()
  @IsNotEmpty()
  city: string;

  @IsString()
  @IsNotEmpty()
  town: string;

  @IsString()
  @IsNotEmpty()
  area: string;

  @IsString()
  @IsOptional()
  country?: string;

  @IsString()
  @IsOptional()
  street?: string;

  @IsNumber()
  @IsOptional()
  @Type(() => Number)
  lat?: number;

  @IsNumber()
  @IsOptional()
  @Type(() => Number)
  lng?: number;

  @IsNumber()
  @IsOptional()
  @Min(1)
  @Max(5)
  @Type(() => Number)
  starRating?: number;

  @IsBoolean()
  @IsOptional()
  @Type(() => Boolean)
  hasParking?: boolean;

  @IsBoolean()
  @IsOptional()
  @Type(() => Boolean)
  hasWifi?: boolean;

  @IsBoolean()
  @IsOptional()
  @Type(() => Boolean)
  hasPool?: boolean;

  @IsBoolean()
  @IsOptional()
  @Type(() => Boolean)
  nearRoad?: boolean;

  @IsBoolean()
  @IsOptional()
  @Type(() => Boolean)
  hasSecurity?: boolean;

  @IsBoolean()
  @IsOptional()
  @Type(() => Boolean)
  hasElevator?: boolean;

  @IsBoolean()
  @IsOptional()
  @Type(() => Boolean)
  hasGenerator?: boolean;

  @IsBoolean()
  @IsOptional()
  @Type(() => Boolean)
  hasWater?: boolean;

  @IsBoolean()
  @IsOptional()
  @Type(() => Boolean)
  petFriendly?: boolean;
}
