import { IsEnum, IsNumber, IsOptional, IsString, IsUUID, Min } from 'class-validator';
import { Type } from 'class-transformer';

export enum PaymentMethodDto {
  MOBILE_MONEY = 'mobile_money',
  BANK_TRANSFER = 'bank_transfer',
  CARD = 'card',
}

export class CreatePaymentDto {
  @IsUUID()
  invoiceId: string;

  @IsNumber()
  @Min(0.01)
  @Type(() => Number)
  amount: number;

  @IsNumber()
  @Min(0)
  @Type(() => Number)
  platformCommission: number;

  @IsNumber()
  @Min(0)
  @Type(() => Number)
  ownerPayout: number;

  @IsEnum(PaymentMethodDto)
  paymentMethod: PaymentMethodDto;

  @IsString()
  providerReference: string;

  @IsOptional()
  transactionDetails?: Record<string, any>;
}
