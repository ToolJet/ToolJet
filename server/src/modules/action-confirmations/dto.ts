import { IsOptional, IsString, MaxLength } from 'class-validator';

/** What the confirm window sends. Both are checked by the service; missing ones fail there with the right status. */
export class ApproveConfirmationDto {
  @IsOptional()
  @IsString()
  @MaxLength(1024)
  password?: string;

  @IsOptional()
  @IsString()
  @MaxLength(256)
  pageKey?: string;
}
