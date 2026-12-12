import { IsDateString } from 'class-validator';

export class RescheduleVisitDto {
  @IsDateString()
  scheduledTime: string;
}
