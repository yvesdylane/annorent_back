import { IsOptional, IsString, IsUUID, Length, Matches, ValidateIf } from 'class-validator';

export class CreateInquiryDto {
  /** The listing asked about: a unit, or a whole property (e.g. a hotel). */
  @ValidateIf((o) => !o.propertyId)
  @IsUUID()
  unitId?: string;

  @ValidateIf((o) => !o.unitId)
  @IsUUID()
  propertyId?: string;

  @IsString()
  @Length(10, 1000)
  message: string;

  @IsOptional()
  @IsString()
  @Matches(/^\+?[0-9 ()-]{6,20}$/, { message: 'contactPhone must be a phone number' })
  contactPhone?: string;
}
