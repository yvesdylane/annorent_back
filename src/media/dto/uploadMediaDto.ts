import { IsEnum, IsNumber, IsOptional, IsString, IsUUID } from 'class-validator';
import { Type } from 'class-transformer';

export enum MediaTypeDto {
  PHOTO = 'photo',
  VIDEO = 'video',
  TOUR_3D = 'tour_3d',
}

export class UploadMediaDto {
  @IsUUID()
  @IsOptional()
  propertyId?: string;

  @IsUUID()
  @IsOptional()
  unitId?: string;

  @IsEnum(MediaTypeDto)
  @IsOptional()
  type?: MediaTypeDto;

  @IsNumber()
  @IsOptional()
  @Type(() => Number)
  position?: number;
}
