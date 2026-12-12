import { IsString, Length } from 'class-validator';

export class ReplyInquiryDto {
  @IsString()
  @Length(2, 2000)
  message: string;
}
