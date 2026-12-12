import { IsString, Length } from 'class-validator';

export class RequestInfoDto {
  /** What the applicant should send or fix, e.g. "The ID photo is blurry". */
  @IsString()
  @Length(10, 500)
  message: string;
}
