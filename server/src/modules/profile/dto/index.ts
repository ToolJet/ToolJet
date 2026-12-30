import { sanitizeInput } from '@helpers/utils.helper';
import { IsString, IsOptional, IsNotEmpty, MaxLength, Length, IsBoolean } from 'class-validator';
import { Exclude, Expose, Transform } from 'class-transformer';

export class ProfileUpdateDto {
  @IsString()
  @IsNotEmpty()
  @Transform(({ value }) => sanitizeInput(value))
  @MaxLength(500)
  first_name: string;

  @IsString()
  @IsOptional()
  @Transform(({ value }) => sanitizeInput(value))
  @MaxLength(500)
  last_name: string;
}

@Exclude()
export class ProfileAvatarResponseDto {
  @Expose()
  id: string;

  @Expose()
  filename: string;
}

export class ProfilePreferencesDto {
  @IsBoolean()
  ai_build_notifications_enabled: boolean;
}

export class MfaConfirmDto {
  @IsString()
  @IsNotEmpty()
  @Length(6, 6)
  otp: string;
}

export class MfaDisableDto {
  @IsString()
  @IsNotEmpty()
  @Length(6, 6)
  otp: string;
}
