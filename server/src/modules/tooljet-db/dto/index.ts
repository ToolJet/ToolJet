import { Transform, Type } from 'class-transformer';
import {
  IsString,
  IsNotEmpty,
  MaxLength,
  MinLength,
  ArrayMinSize,
  IsArray,
  IsOptional,
  Matches,
  ValidatorConstraint,
  ValidatorConstraintInterface,
  Validate,
  registerDecorator,
  ValidationArguments,
  ValidationOptions,
  ValidateNested,
  IsBoolean,
  IsObject,
  IsIn,
} from 'class-validator';
import {
  sanitizeInput,
  formatTimestamp,
  validateDefaultValue,
  formatJSONB,
  stringifyBoolean,
} from 'src/helpers/utils.helper';
import { TooljetDatabaseDataTypes, TJDB } from '../types';
import { isValidColumnName } from '../helpers/column-definition';

export function Match(property: string, validationOptions?: ValidationOptions) {
  return (object: any, propertyName: string) => {
    registerDecorator({
      target: object.constructor,
      propertyName,
      options: validationOptions,
      constraints: [property],
      validator: MatchTypeConstraint,
    });
  };
}

@ValidatorConstraint({ name: 'Match' })
export class MatchTypeConstraint implements ValidatorConstraintInterface {
  validate(value: any, args: ValidationArguments) {
    const [relatedPropertyName] = args.constraints;
    const relatedType = (args.object as any)[relatedPropertyName];

    return this.matchType(value, relatedType);
  }

  defaultMessage(args: ValidationArguments) {
    const [relatedPropertyName] = args.constraints;
    return `${relatedPropertyName} and ${args.property} don't match`;
  }

  matchType(value, relatedType) {
    if (relatedType === 'character varying' || relatedType === 'timestamp with time zone' || relatedType === 'jsonb') {
      return typeof value === 'string';
    }

    if (relatedType === 'integer' || relatedType === 'bigint' || relatedType === 'double precision') {
      const isInt = Number.isInteger(value);
      const isFloat = !Number.isInteger(value) && !isNaN(value);
      return isInt || isFloat;
    }

    if (relatedType === 'boolean') {
      return value === 'true' || value === 'false';
    }

    return typeof value === relatedType;
  }
}

@ValidatorConstraint({ name: 'SQLInjection' })
export class SQLInjectionValidator implements ValidatorConstraintInterface {
  validate(value: any) {
    // Todo: add validations to overcome for SQL Injection
    const sql_meta = new RegExp('^[a-zA-Z0-9_ .]*$', 'i');
    // . and @ are allowed in email
    const allowedSpecialChars = new RegExp('^[a-zA-Z0-9_.+-]+@[a-zA-Z0-9-]+.[a-zA-Z0-9-.]+$', 'i');

    if (sql_meta.test(value)) {
      return true;
    }

    if (allowedSpecialChars.test(value)) {
      return true;
    }

    return false;
  }

  defaultMessage(args: ValidationArguments) {
    return `special characters not supported for ${args.property} field`;
  }
}

@ValidatorConstraint({ name: 'reservedkeyword', async: false })
class ReservedKeywordConstraint implements ValidatorConstraintInterface {
  validate(value: string) {
    return !/^(ABORT|ABS|ABSOLUTE|ACCESS|ACTION|ADA|ADD|ADMIN|AFTER|AGGREGATE|ALL|ALLOCATE|ALTER|ANALYSE|ANALYZE|AND|ANY|ARE|ARRAY|AS|ASC|ASENSITIVE|ASSERTION|ASSIGNMENT|ASYMMETRIC|AT|ATOMIC|ATTRIBUTE|ATTRIBUTES|AUTHORIZATION|AVG|BACKWARD|BEFORE|BEGIN|BERNOULLI|BETWEEN|BIGINT|BINARY|BIT|BITVAR|BIT_LENGTH|BLOB|BOOLEAN|BOTH|BREADTH|BY|C|CACHE|CALL|CALLED|CARDINALITY|CASCADE|CASCADED|CASE|CAST|CATALOG|CATALOG_NAME|CEIL|CEILING|CHAIN|CHAR|CHARACTER|CHARACTERISTICS|characters|CHARACTER_LENGTH|CHARACTER_SET_CATALOG|CHARACTER_SET_NAME|CHARACTER_SET_SCHEMA|CHAR_LENGTH|CHECK|CHECKED|CHECKPOINT|CLASS|CLASS_ORIGIN|CLOB|CLOSE|CLUSTER|COALESCE|COBOL|COLLATE|COLLATION|COLLATION_CATALOG|COLLATION_NAME|COLLATION_SCHEMA|COLLECT|COLUMN|COLUMN_NAME|COMMAND_FUNCTION|COMMAND_FUNCTION_CODE|COMMENT|COMMIT|COMMITTED|COMPLETION|CONDITION|CONDITION_NUMBER|CONNECT|CONNECTION|CONNECTION_NAME|CONSTRAINT|CONSTRAINTS|CONSTRAINT_CATALOG|CONSTRAINT_NAME|CONSTRAINT_SCHEMA|CONSTRUCTOR|CONTAINS|CONTINUE|CONVERSION|CONVERT|COPY|CORR|CORRESPONDING|COUNT|COVAR_POP|COVAR_SAMP|CREATE|CREATEDB|CREATEROLE|CREATEUSER|CROSS|CSV|CUBE|CUME_DIST|CURRENT|CURRENT_DATE|CURRENT_DEFAULT_TRANSFORM_GROUP|CURRENT_PATH|CURRENT_ROLE|CURRENT_TIME|CURRENT_TIMESTAMP|CURRENT_TRANSFORM_GROUP_FOR_TYPE|CURRENT_USER|CURSOR|CURSOR_NAME|CYCLE|DATA|DATABASE|DATE|DATETIME_INTERVAL_CODE|DATETIME_INTERVAL_PRECISION|DAY|DEALLOCATE|DEC|DECIMAL|DECLARE|DEFAULT|DEFAULTS|DEFERRABLE|DEFERRED|DEFINED|DEFINER|DELETE|DELIMITER|DELIMITERS|DENSE_RANK|DEPTH|DEREF|DERIVED|FROM|DESC|DISTINCT|DO|ELSE|END|EXCEPT|FALSE|FETCH|FOR|FOREIGN|FREEZE|FULL|GRANT|GROUP|HAVING|ILIKE|IN|INITIALLY|INNER|INTERSECT|INTO|IS|ISNULL|JOIN|LATERAL|LEADING|LEFT|LIKE|LIMIT|LOCALTIME|LOCALTIMESTAMP|NATURAL|NOT|NOTNULL|NULL|OFFSET|ON|ONLY|OR|ORDER|OUTER|OVERLAPS|PLACING|PRIMARY|REFERENCES|RETURNING|RIGHT|SELECT|SESSION_USER|SIMILAR|SOME|SYMMETRIC|SYSTEM_USER|TABLE|TABLESAMPLE|THEN|TO|TRAILING|TRUE|UNION|UNIQUE|USER|USING|VARIADIC|VERBOSE|WHEN|WHERE|WINDOW|WITH|CONCURRENTLY|CURRENT_CATALOG|CURRENT_SCHEMA) *$/i.test(
      value
    ) as boolean;
  }
}

@ValidatorConstraint({ name: 'ColumnName' })
class ColumnNameConstraint implements ValidatorConstraintInterface {
  validate(value: unknown) {
    return isValidColumnName(value);
  }

  defaultMessage(args: ValidationArguments) {
    return `${args.property}: each column name must be 1 to 63 bytes long and cannot contain double quotes`;
  }
}

function formatColumnDefault({ value, obj }) {
  const params = { data_type: sanitizeInput(obj.data_type) };
  const sanitizedValue = sanitizeInput(stringifyBoolean(formatJSONB(value, params)));
  return validateDefaultValue(formatTimestamp(sanitizedValue, params), params);
}

export class ConstraintTypeDto {
  @IsBoolean()
  @Validate(SQLInjectionValidator)
  is_not_null: boolean;

  @IsBoolean()
  @Validate(SQLInjectionValidator)
  is_primary_key: Array<string>;

  @IsBoolean()
  @Validate(SQLInjectionValidator)
  is_unique: boolean;
}

export class CreatePostgrestTableDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(100, { message: 'Table name must be at most 100 characters' })
  @MinLength(1, { message: 'Table name must be at least 1 character' })
  @Matches(/^[a-zA-Z0-9_]*$/, {
    message:
      'Unexpected character found in table name. Table name can only contain alphabets, numbers and underscores.',
  })
  @Validate(SQLInjectionValidator)
  table_name: string;

  @IsArray()
  @ArrayMinSize(1, { message: 'Table must have at least 1 column' })
  @ValidateNested({ each: true })
  @Type(() => PostgrestTableColumnDto)
  columns: PostgrestTableColumnDto[];

  @IsArray()
  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => PostgrestForeignKeyDto)
  foreign_keys: Array<PostgrestForeignKeyDto>;

  // Purely a display label for the migration this creates - optional, TooljetDbMigrationRecorderService
  // generates a default when left blank.
  @IsOptional()
  @IsString()
  @MaxLength(120, { message: 'Migration name must be less than 120 characters' })
  migration_name?: string;
}

export class PostgrestForeignKeyDto {
  @IsArray()
  @ArrayMinSize(1, { message: 'Foreign key must have atleast 1 column' })
  @Validate(ColumnNameConstraint, { each: true })
  column_names: Array<string>;

  @IsString()
  @IsNotEmpty()
  @MaxLength(100, { message: 'Referenced table name must be at most 100 characters' })
  @MinLength(1, { message: 'Referenced table name must be at least 1 character' })
  @Matches(/^[a-zA-Z0-9_]*$/, {
    message:
      'Unexpected character found in table name. Table name can only contain alphabets, numbers and underscores.',
  })
  @Validate(SQLInjectionValidator)
  referenced_table_name: string;

  @IsArray()
  @ArrayMinSize(1, { message: 'Foreign key must have atleast 1 referenced column' })
  @Validate(ColumnNameConstraint, { each: true })
  referenced_column_names: Array<string>;

  @IsString()
  @IsIn(['RESTRICT', 'NO ACTION', 'CASCADE', 'SET NULL', 'SET DEFAULT'], {
    message: 'On-remove operation has invalid input',
  })
  @IsOptional()
  on_delete: string;

  @IsString()
  @IsIn(['RESTRICT', 'NO ACTION', 'CASCADE', 'SET NULL', 'SET DEFAULT'], {
    message: 'On-delete operation has invalid input',
  })
  @IsOptional()
  on_update: string;
}

export class PostgrestTableColumnDto {
  @IsString()
  @IsNotEmpty()
  @Transform(({ value }) => sanitizeInput(value))
  @MaxLength(31, { message: 'Column name must be less than 32 characters' })
  @MinLength(1, { message: 'Column name must be at least 1 character' })
  @Matches(/^[a-zA-Z_][a-zA-Z0-9_]*$/, {
    message:
      '  $value : Column name must start with a letter or underscore and can only contain letters, numbers and underscores',
  })
  @Validate(ReservedKeywordConstraint, {
    message: ' $value : Column name cannot be a reserved keyword',
  })
  @Validate(SQLInjectionValidator, { message: 'Column name does not support special characters' })
  column_name: string;

  @IsIn(Object.values(TJDB), { message: 'Incorrect datatype.' })
  @IsNotEmpty()
  @Transform(({ value }) => sanitizeInput(value))
  @Validate(SQLInjectionValidator)
  data_type: TooljetDatabaseDataTypes;

  @IsOptional()
  @Transform(formatColumnDefault)
  @Match('data_type', {
    message: 'Default value must match the data type',
  })
  // @Validate(SQLInjectionValidator, { message: 'Default value does not support special characters except "." and "@"' })
  column_default: string | number | boolean;

  @IsOptional()
  constraints_type: ConstraintTypeDto;

  @IsOptional()
  configurations: Record<string, any>;
}

export class EditTableColumnsDto {
  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => PostgrestTableColumnDto)
  old_column: PostgrestTableColumnDto;

  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => PostgrestTableColumnDto)
  new_column: PostgrestTableColumnDto;
}

export class EditTableDto {
  @IsString()
  @IsNotEmpty()
  @MinLength(1, { message: 'Table name must be at least 1 character' })
  @Matches(/^[a-zA-Z0-9_]*$/, {
    message:
      'Unexpected character found in table name. Table name can only contain alphabets, numbers and underscores.',
  })
  @Validate(SQLInjectionValidator, { message: 'Table name does not support special characters' })
  table_name: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100, { message: 'Table name must be at most 100 characters' })
  @MinLength(1, { message: 'Table name must be at least 1 character' })
  @Matches(/^[a-zA-Z0-9_]*$/, {
    message:
      'Unexpected character found in table name. Table name can only contain alphabets, numbers and underscores.',
  })
  @Validate(SQLInjectionValidator, { message: 'Table name does not support special characters' })
  new_table_name: string;

  @IsArray()
  @ArrayMinSize(1, { message: 'Table must have at least 1 column' })
  @ValidateNested({ each: true })
  @Type(() => EditTableColumnsDto)
  columns: EditTableColumnsDto[];

  @IsOptional()
  @IsString()
  @MaxLength(120, { message: 'Migration name must be less than 120 characters' })
  migration_name?: string;
}

// Optional migration label for the three DELETE routes (drop_table, drop_column,
// delete_foreign_key) - same validation every other structured-migration DTO in this file gives
// migration_name. Read via `@Query()`, not `@Body()`: a body on DELETE has no defined HTTP
// semantics, proxies and some clients drop it, so a body-bound param silently arrives as
// undefined with nothing erroring. The global ValidationPipe only whitelist/type-checks a
// `@Body()`/`@Query()` bound to a DTO class - a raw `@Body('migration_name')`/`@Query('migration_name')`
// param extraction bypasses it entirely and lets any JSON type through to the recorded migration's name.
export class MigrationNameQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(120, { message: 'Migration name must be less than 120 characters' })
  migration_name?: string;
}

// Same validation gap as MigrationNameQueryDto above, but on PATCH/POST/PUT routes that already
// have a real body. EditColumnRequestDto itself is declared further down, after EditColumnTableDto
// - `emitDecoratorMetadata` turns its `column: EditColumnTableDto` property type into a real
// runtime reference (not just a compile-time type), so it can't forward-reference a class declared
// later in the same module.
export class CreateForeignKeyRequestDto {
  @IsArray()
  @ArrayMinSize(1, { message: 'Foreign key must have atleast 1 column' })
  @ValidateNested({ each: true })
  @Type(() => PostgrestForeignKeyDto)
  foreign_keys: Array<PostgrestForeignKeyDto>;

  @IsOptional()
  @IsString()
  @MaxLength(120, { message: 'Migration name must be less than 120 characters' })
  migration_name?: string;
}

export class UpdateForeignKeyRequestDto extends CreateForeignKeyRequestDto {
  @IsString()
  @IsNotEmpty()
  foreign_key_id: string;
}

export class EditColumnTableDto {
  @IsOptional()
  @IsString()
  @Transform(({ value }) => sanitizeInput(value))
  @MaxLength(31, { message: 'Column name must be less than 32 characters' })
  @MinLength(1, { message: 'Column name must be at least 1 character' })
  @Matches(/^[a-zA-Z_][a-zA-Z0-9_]*$/, {
    message:
      '  $value : Column name must start with a letter or underscore and can only contain letters, numbers and underscores',
  })
  @Validate(ReservedKeywordConstraint, {
    message: ' $value : Column name cannot be a reserved keyword',
  })
  @Validate(SQLInjectionValidator, { message: 'Column name does not support special characters' })
  new_column_name: string;

  @IsNotEmpty()
  @IsString()
  @Transform(({ value }) => sanitizeInput(value))
  @MinLength(1, { message: 'Column name must be at least 1 character' })
  @Matches(/^[a-zA-Z_][a-zA-Z0-9_]*$/, {
    message:
      '  $value : Column name must start with a letter or underscore and can only contain letters, numbers and underscores',
  })
  @Validate(ReservedKeywordConstraint, {
    message: ' $value : Column name cannot be a reserved keyword',
  })
  @Validate(SQLInjectionValidator, { message: 'Column name does not support special characters' })
  column_name: string;

  @IsIn(Object.values(TJDB), { message: 'Incorrect datatype.' })
  @IsNotEmpty()
  @Transform(({ value }) => sanitizeInput(value))
  @Validate(SQLInjectionValidator)
  data_type: TooljetDatabaseDataTypes;

  @IsOptional()
  @Transform(formatColumnDefault)
  @Match('data_type', {
    message: 'Default value must match the data type',
  })
  // @Validate(SQLInjectionValidator, { message: 'Default value does not support special characters except "." and "@"' })
  column_default: string | number | boolean;

  @IsOptional()
  constraints_type: ConstraintTypeDto;

  @IsOptional()
  configurations: any;
}

export class EditColumnRequestDto {
  @ValidateNested()
  @Type(() => EditColumnTableDto)
  column: EditColumnTableDto;

  @IsOptional()
  @IsString()
  foreignKeyIdToDelete?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120, { message: 'Migration name must be less than 120 characters' })
  migration_name?: string;
}

export class AddColumnDto {
  @ValidateNested()
  @Type(() => PostgrestTableColumnDto)
  @IsNotEmpty()
  column: PostgrestTableColumnDto;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PostgrestForeignKeyDto)
  foreign_keys: Array<PostgrestForeignKeyDto>;

  @IsOptional()
  @IsString()
  @MaxLength(120, { message: 'Migration name must be less than 120 characters' })
  migration_name?: string;
}
