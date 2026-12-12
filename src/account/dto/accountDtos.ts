import { IsBoolean, IsEmail, IsOptional, IsString, Length, Matches, MaxLength } from 'class-validator';

const PHONE = /^\+?[0-9 ()-]{6,20}$/;

export class UpdateProfileDto {
  @IsOptional()
  @IsString()
  @Length(2, 120)
  name?: string;

  @IsOptional()
  @IsEmail()
  email?: string;

  /** Empty string removes the phone. */
  @IsOptional()
  @IsString()
  @Matches(/^$|^\+?[0-9 ()-]{6,20}$/, { message: 'phoneNumber must be a phone number' })
  phoneNumber?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  city?: string;
}

export class UpdateBusinessDto {
  @IsOptional()
  @IsString()
  @Length(2, 120)
  businessName?: string;

  @IsOptional()
  @IsEmail()
  contactEmail?: string;

  @IsOptional()
  @IsString()
  @Matches(PHONE, { message: 'contactPhone must be a phone number' })
  contactPhone?: string;

  /** Empty string removes it. */
  @IsOptional()
  @IsString()
  @Matches(/^$|^\+?[0-9 ()-]{6,20}$/, { message: 'whatsapp must be a phone number' })
  whatsapp?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  city?: string;

  @IsOptional()
  @IsString()
  @MaxLength(600)
  about?: string;
}

export class UpdateNotificationsDto {
  @IsOptional() @IsBoolean() newMessages?: boolean;
  @IsOptional() @IsBoolean() bookingUpdates?: boolean;
  @IsOptional() @IsBoolean() savedSearchAlerts?: boolean;
  @IsOptional() @IsBoolean() productNews?: boolean;
}
