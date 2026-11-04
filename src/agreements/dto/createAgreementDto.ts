import { IsDateString, IsEnum, IsNumber, IsOptional, IsUUID, Min } from 'class-validator';
import { Type } from 'class-transformer';

export enum BillingIntervalDto {
  DAILY = 'daily',
  MONTHLY = 'monthly',
  YEARLY = 'yearly',
}

export class CreateAgreementDto {
  @IsUUID()
  unitId: string;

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
