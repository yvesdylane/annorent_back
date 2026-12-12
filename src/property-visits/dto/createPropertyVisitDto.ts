import { IsString, Matches, MaxLength, IsDateString, IsOptional, IsUUID } from 'class-validator';

export class CreatePropertyVisitDto {
  @IsUUID()
  propertyId: string;

  @IsUUID()
  @IsOptional()
  unitId?: string;

  @IsDateString()
  scheduledTime: string;

  /** A note for the host, e.g. "I'll come with my partner". */
  @IsOptional()
  @IsString()
  @MaxLength(300)
  note?: string;

  /** A phone number for this visit; when missing, hosts see the account's phone. */
  @IsOptional()
  @IsString()
  @Matches(/^\+?[0-9 ()-]{6,20}$/, { message: 'contactPhone must be a phone number' })
  contactPhone?: string;
}
