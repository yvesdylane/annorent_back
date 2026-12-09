import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import { PaginationDto } from '../../common/dto/pagination.dto.js';
import { PropertyTypeDto } from './createPropertyDto.js';

/** Public property search: pagination plus optional filters. */
export class ListPropertiesDto extends PaginationDto {
  @IsEnum(PropertyTypeDto)
  @IsOptional()
  propertyType?: PropertyTypeDto;

  @IsString()
  @MaxLength(80)
  @IsOptional()
  city?: string;

  /** Free text matched against name, area, town and city. */
  @IsString()
  @MaxLength(80)
  @IsOptional()
  q?: string;
}
