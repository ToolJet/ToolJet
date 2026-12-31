import {
  IsEmail,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import { lowercaseString, sanitizeInput } from 'src/helpers/utils.helper';
import { Transform } from 'class-transformer';

export class AppAuthenticationDto {
  @IsEmail()
  @Transform(({ value }) => lowercaseString(value))
  @IsNotEmpty()
  email: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(100, { message: 'Password should be Max 100 characters' })
  password: string;

  @IsString()
  @IsNotEmpty()
  @IsOptional()
  redirectTo: string;
}

export class AppSignupDto {
  @IsString()
  @Transform(({ value }) => value?.trim())
  @IsNotEmpty()
  @MaxLength(99, { message: 'Invalid name' })
  name: string;

  @IsEmail()
  @Transform(({ value }) => lowercaseString(value))
  @IsNotEmpty()
  /* NOTE: this change was for attackers not to use random email addresses. Should remove this or find a better way later */
  @MaxLength(99, { message: 'Invalid email' })
  email: string;

  @IsString()
  @IsNotEmpty()
  @MinLength(5, { message: 'Password should contain more than 5 characters' })
  @MaxLength(100, { message: 'Password should be Max 100 characters' })
  password: string;

  @IsOptional()
  @IsUUID()
  organizationId: string;

  @IsString()
  @IsOptional()
  redirectTo: string;
}

export class AppForgotPasswordDto {
  @IsEmail()
  @IsNotEmpty()
  @Transform(({ value }) => lowercaseString(value))
  email: string;

  @IsString()
  @IsOptional()
  @Matches(/^\/applications\/[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*\/?(?:[?#][^\\\s]*)?$/, {
    message: 'redirectTo must be a relative /applications/ path',
  })
  redirectTo?: string;

  @IsString()
  @IsOptional()
  @Matches(/^[a-zA-Z0-9_-]+$/)
  orgSlug?: string;
}

export class AppPasswordResetDto {
  @IsString()
  @Transform(({ value }) => value?.trim())
  @IsNotEmpty()
  @MinLength(5, { message: 'Password should contain more than 5 letters' })
  @MaxLength(100, { message: 'Password should be Max 100 characters' })
  password: string;

  @IsString()
  @IsNotEmpty()
  token: string;
}

export class MfaVerifyDto {
  @IsString()
  @IsNotEmpty()
  mfa_token: string;

  @IsString()
  @IsNotEmpty()
  @Length(6, 6)
  otp: string;
}

export class ChangePasswordDto {
  @IsString()
  @Transform(({ value }) => value?.trim())
  @IsNotEmpty()
  @MinLength(5, { message: 'Password should contain more than 5 characters' })
  @MaxLength(100, { message: 'Password should be Max 100 characters' })
  newPassword: string;
}

export class CreateAiUserDto {
  @IsString()
  @Transform(({ value }) => sanitizeInput(value))
  @MaxLength(99, { message: 'Invalid name' })
  name: string;

  @IsEmail()
  @Transform(({ value }) => {
    const newValue = sanitizeInput(value);
    return lowercaseString(newValue);
  })
  @MaxLength(99, { message: 'Invalid email' })
  email: string;

  @IsString()
  @MinLength(5, { message: 'Password should contain more than 5 letters' })
  password: string;

  @IsOptional()
  utmParams?: Record<string, any>;

  @IsString()
  @IsNotEmpty()
  otp: string;
}
