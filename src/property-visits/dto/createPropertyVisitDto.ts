import { IsDateString, IsOptional, IsUUID } from 'class-validator';

export class CreatePropertyVisitDto {
  @IsUUID()
  propertyId: string;

  @IsUUID()
  @IsOptional()
  unitId?: string;

  @IsDateString()
  scheduledTime: string;
}
