import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsString,
  IsUUID,
  MaxLength,
  Length,
  Validate,
  ValidationArguments,
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from 'class-validator';

@ValidatorConstraint({ name: 'noNulCharacter', async: false })
class NoNulCharacterConstraint implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    return typeof value === 'string' && !value.includes('\u0000');
  }

  defaultMessage(args: ValidationArguments): string {
    return `${args.property} must not contain a NUL character`;
  }
}

export class CreateSuggestionDto {
  @IsString()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @Length(1, 500)
  @Validate(NoNulCharacterConstraint)
  suggestion_text: string;
}

export class ReceiveSuggestionDto extends CreateSuggestionDto {
  @IsUUID()
  instance_id: string;

  @IsEmail()
  @MaxLength(255)
  email: string;
}
