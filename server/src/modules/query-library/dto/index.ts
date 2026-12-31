import { Exclude, Expose, plainToInstance, Transform } from 'class-transformer';
import {
  IsString,
  IsNotEmpty,
  MaxLength,
  IsUUID,
  IsObject,
  IsOptional,
  ValidateIf,
  NotContains,
  IsNotIn,
  Matches,
  ValidateBy,
} from 'class-validator';
import { LibraryQuery } from '@entities/library_query.entity';
import { LibraryQueryFolder } from '@entities/library_query_folder.entity';
import { DataSource } from '@entities/data_source.entity';
import { validLibraryInputs } from '@modules/data-queries/library/library-query.util';

// One library query's options as JSON text. Every saved version keeps a copy, so a draft cannot grow without bound.
export const LIBRARY_OPTIONS_MAX_LENGTH = 1_000_000;
export const MaxJsonLength = (max: number) =>
  ValidateBy({
    name: 'maxJsonLength',
    validator: {
      validate: (value: unknown) => {
        try {
          return JSON.stringify(value ?? null).length <= max;
        } catch {
          return false; // too deep to serialize
        }
      },
      defaultMessage: () => `$property must be at most ${max} characters as JSON`,
    },
  });

export const LibraryInputs = () =>
  ValidateBy({
    name: 'libraryInputs',
    validator: {
      validate: validLibraryInputs,
      defaultMessage: () => 'options.inputs must be a list of inputs, each with a text name',
    },
  });

// Names are stored trimmed, so ' orders ' and 'orders' are the same name.
const trimName = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class LibraryFolderDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  @Matches(/\S/)
  @NotContains('\n')
  @Transform(trimName)
  name: string;
}
export class CreateLibraryQueryDto extends LibraryFolderDto {
  @IsString()
  @IsNotEmpty()
  @IsNotIn(['runpy', 'workflows', 'library', 'tooljetstorage'])
  kind: string;
  @ValidateIf((_object, value) => value !== null)
  @IsUUID()
  dataSourceId: string | null;
  @IsObject()
  @MaxJsonLength(LIBRARY_OPTIONS_MAX_LENGTH)
  @LibraryInputs()
  options: Record<string, unknown>;
  @IsOptional()
  @IsUUID()
  folderId?: string | null;
}
export class UpdateLibraryQueryDto {
  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  @Matches(/\S/)
  @NotContains('\n')
  @Transform(trimName)
  name?: string;
  @IsOptional()
  @IsUUID()
  folderId?: string | null;
}
export class ChangeLibraryDataSourceDto {
  @IsUUID()
  dataSourceId: string;
}
@Exclude()
export class LibraryQueryResponseDto {
  @Expose() id: string;
  @Expose() name: string;
  @Expose() folderId: string | null;
  // Present in the list only: what the query runs on, taken from its newest saved version or else its first draft.
  @Expose() kind?: string;
  @Expose() dataSourceId?: string | null;
  @Expose() createdAt: Date;
  @Expose() updatedAt: Date;
}
export type LibraryQueryListItem = LibraryQuery & { kind?: string; dataSourceId?: string | null };
@Exclude()
export class LibraryQueryCreatedResponseDto extends LibraryQueryResponseDto {
  @Expose() draftId: string;
}
export const toLibraryQueryCreatedResponse = (
  query: LibraryQuery & { draftId: string }
): LibraryQueryCreatedResponseDto =>
  plainToInstance(LibraryQueryCreatedResponseDto, { ...toLibraryQueryResponse(query), draftId: query.draftId });
@Exclude()
export class LibraryFolderResponseDto {
  @Expose() id: string;
  @Expose() name: string;
  @Expose() createdAt: Date;
  @Expose() updatedAt: Date;
}
export const toLibraryQueryResponse = (query: LibraryQueryListItem): LibraryQueryResponseDto =>
  plainToInstance(LibraryQueryResponseDto, {
    id: query.id,
    name: query.name,
    folderId: query.folderId ?? null,
    kind: query.kind,
    dataSourceId: query.dataSourceId,
    createdAt: query.createdAt,
    updatedAt: query.updatedAt,
  });
export const toLibraryFolderResponse = (folder: LibraryQueryFolder): LibraryFolderResponseDto =>
  plainToInstance(LibraryFolderResponseDto, {
    id: folder.id,
    name: folder.name,
    createdAt: folder.createdAt,
    updatedAt: folder.updatedAt,
  });

@Exclude()
export class LibraryStaticDataSourceResponseDto {
  @Expose() id: string;
  @Expose() name: string;
  @Expose() kind: string;
  @Expose() type: string;
}
export const toLibraryStaticDataSourceResponse = (source: DataSource): LibraryStaticDataSourceResponseDto =>
  plainToInstance(LibraryStaticDataSourceResponseDto, {
    id: source.id,
    name: source.name,
    kind: source.kind,
    type: source.type,
  });
