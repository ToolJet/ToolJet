import { Transform } from 'class-transformer';
import { IsString, Length, Matches } from 'class-validator';

export class CreateSuggestionDto {
  @IsString()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @Length(1, 500)
  @Matches(/^[^\u0000]*$/, { message: 'suggestion_text must not contain a NUL character' })
  suggestion_text: string;
}
