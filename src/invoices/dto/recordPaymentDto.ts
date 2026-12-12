import { IsDateString, IsIn, IsOptional, IsString, Length } from 'class-validator';

/** A payment the tenant made to the owner directly (issue #69). */
export class RecordPaymentDto {
  @IsIn(['cash', 'mobile_money', 'bank_transfer'])
  method: 'cash' | 'mobile_money' | 'bank_transfer';

  /** Mobile money transaction id, bank reference… */
  @IsOptional()
  @IsString()
  @Length(0, 120)
  reference?: string;

  /** The day the tenant paid (YYYY-MM-DD); today when left out. */
  @IsOptional()
  @IsDateString()
  paidOn?: string;
}
