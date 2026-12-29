import { Expose, Type } from 'class-transformer';

export class TableUserResponseDto {
  @Expose()
  id: string;

  @Expose()
  name: string;

  @Expose()
  type: string;
}

export class MissingTableResponseDto {
  @Expose()
  id: string;

  @Expose()
  coRelationId: string;

  @Expose()
  name: string;

  @Expose()
  isDummy: boolean;

  /** No branch has it any more. */
  @Expose()
  isDeleted: boolean;

  @Expose()
  @Type(() => TableUserResponseDto)
  usedBy: TableUserResponseDto[];
}
