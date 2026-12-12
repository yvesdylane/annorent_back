import { IsDateString, IsEnum, IsNumber, IsOptional, IsString, IsUUID, Length, Min } from 'class-validator';
import { Type } from 'class-transformer';

export enum BillingIntervalDto {
  DAILY = 'daily',
  MONTHLY = 'monthly',
  YEARLY = 'yearly',
}

export class CreateAgreementDto {
  /** The home; optional when visitId is given (the viewing's home). */
  @IsUUID()
  @IsOptional()
  unitId?: string;

  /** Propose to the person who viewed the home (issue #67). */
  @IsUUID()
  @IsOptional()
  visitId?: string;

  /** Extra terms the tenant reads before accepting (deposit, notice period…). */
  @IsString()
  @IsOptional()
  @Length(0, 2000)
  terms?: string;

  @IsUUID()
  @IsOptional()
  bookingId?: string;

  @IsUUID()
  @IsOptional()
  tenantId?: string;

  @IsNumber()
  @Min(0)
  @Type(() => Number)
  agreedAmount: number;

  @IsEnum(BillingIntervalDto)
  @IsOptional()
  billingInterval?: BillingIntervalDto;

  @IsDateString()
  startDate: string;

  @IsDateString()
  @IsOptional()
  endDate?: string;
}
