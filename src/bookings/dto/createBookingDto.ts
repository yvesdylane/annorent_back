import { Max, Min, IsInt, IsOptional, IsDateString, IsEnum, IsNotEmpty, IsUUID } from 'class-validator';

export enum BookingTypeDto {
  RESERVATION = 'reservation',
  RENTAL_BOOKING = 'rental_booking',
}

export class CreateBookingDto {
  @IsUUID()
  unitId: string;

  @IsEnum(BookingTypeDto)
  bookingType: BookingTypeDto;

  @IsDateString()
  startTime: string;

  @IsDateString()
  endTime: string;

  /** How many people are staying. */
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(20)
  guests?: number;
}
