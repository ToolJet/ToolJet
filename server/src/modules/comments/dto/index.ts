import { Exclude, Expose, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsDefined,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { CommentAnchorType, CommentThreadStatus } from '@entities/app_comment_thread.entity';
import { ANCHOR_TYPES, COMMENT_BODY_MAX_LENGTH, MENTIONS_MAX, THREAD_STATUSES } from '../constants';

// ---- Shared by requests and responses ----

@Exclude()
export class SourceLocationDto {
  @Expose()
  @IsString()
  @MaxLength(1024)
  file: string;

  @Expose()
  @IsInt()
  @Min(1)
  line: number;

  @Expose()
  @IsInt()
  @Min(0)
  col: number;

  @Expose()
  @IsString()
  @MaxLength(128)
  tag: string;

  /** Which of the elements this call site rendered (list rows). */
  @Expose()
  @IsInt()
  @Min(0)
  index: number;
}

/** React Builder anchors, tried in this order when the pin is drawn. */
@Exclude()
export class CodeAnchorsDto {
  /** Only when the editor had a dev build loaded. */
  @Expose()
  @IsOptional()
  @ValidateNested()
  @Type(() => SourceLocationDto)
  source?: SourceLocationDto;

  @Expose()
  @IsString()
  @IsNotEmpty()
  @MaxLength(2048)
  selector: string;
}

// ---- Requests ----

/**
 * Where a pin sits. Only the anchor fields of the given type are kept: `componentId` for `component`, `anchors` and
 * `route` for `code`, neither for `canvas`.
 */
export class ThreadAnchorDto {
  @IsIn(ANCHOR_TYPES)
  anchorType: CommentAnchorType;

  /** A component of this app, in any version; the thread stores its co_relation_id (as `anchorRef`). */
  @ValidateIf((anchor: ThreadAnchorDto) => anchor.anchorType === 'component')
  @IsUUID()
  componentId: string | null;

  @ValidateIf((anchor: ThreadAnchorDto) => anchor.anchorType === 'code')
  @IsDefined()
  @ValidateNested()
  @Type(() => CodeAnchorsDto)
  anchors: CodeAnchorsDto | null;

  @IsInt()
  @Min(0)
  anchorIndex: number;

  @IsNumber()
  @Min(0)
  @Max(100)
  offsetX: number;

  @IsNumber()
  @Min(0)
  @Max(100)
  offsetY: number;

  @ValidateIf((anchor: ThreadAnchorDto) => anchor.pageCoRelationId !== null)
  @IsUUID()
  pageCoRelationId: string | null;

  @ValidateIf((anchor: ThreadAnchorDto) => anchor.anchorType === 'code')
  @IsString()
  @MaxLength(2048)
  route: string | null;
}

export class CommentBodyDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(COMMENT_BODY_MAX_LENGTH)
  body: string;

  /** Ids of the users mentioned in `body`; each must be an active member of the workspace. */
  @IsArray()
  @ArrayMaxSize(MENTIONS_MAX)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  mentions: string[];
}

export class CreateThreadDto {
  @IsDefined()
  @ValidateNested()
  @Type(() => ThreadAnchorDto)
  anchor: ThreadAnchorDto;

  @IsDefined()
  @ValidateNested()
  @Type(() => CommentBodyDto)
  comment: CommentBodyDto;
}

export class UpdateThreadStatusDto {
  @IsIn(THREAD_STATUSES)
  status: CommentThreadStatus;
}

export class PeopleQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;
}

export class ListThreadsQueryDto {
  @IsOptional()
  @IsIn(THREAD_STATUSES)
  status?: CommentThreadStatus;
}

// ---- Responses ----

@Exclude()
export class CommentUserResponseDto {
  @Expose() id: string;
  @Expose() firstName: string;
  @Expose() lastName: string;
}

@Exclude()
export class CommentResponseDto {
  @Expose() id: string;
  @Expose() threadId: string;
  @Expose() body: string;
  @Expose() mentions: string[];
  /** Null once the author's account is deleted. */
  @Expose() @Type(() => CommentUserResponseDto) user: CommentUserResponseDto | null;
  @Expose() createdAt: Date;
  @Expose() updatedAt: Date;
}

@Exclude()
export class ThreadResponseDto {
  @Expose() id: string;
  @Expose() appId: string;
  @Expose() pageCoRelationId: string | null;
  @Expose() route: string | null;
  @Expose() anchorType: CommentAnchorType;
  @Expose() anchorRef: string | null;
  @Expose() @Type(() => CodeAnchorsDto) anchors: CodeAnchorsDto | null;
  @Expose() anchorIndex: number;
  @Expose() offsetX: number;
  @Expose() offsetY: number;
  @Expose() status: CommentThreadStatus;
  /** Null once the creator's account is deleted. */
  @Expose() @Type(() => CommentUserResponseDto) creator: CommentUserResponseDto | null;
  @Expose() createdAt: Date;
  @Expose() updatedAt: Date;
}

@Exclude()
export class ThreadDetailResponseDto extends ThreadResponseDto {
  /** Oldest first. */
  @Expose() @Type(() => CommentResponseDto) comments: CommentResponseDto[];
}

/** A row of the Comments tab. */
@Exclude()
export class ThreadSummaryResponseDto extends ThreadResponseDto {
  @Expose() @Type(() => CommentResponseDto) firstComment: CommentResponseDto;
  @Expose() commentCount: number;
  @Expose() lastActivityAt: Date;
}

@Exclude()
export class ThreadListResponseDto {
  /** Most recent activity first. */
  @Expose() @Type(() => ThreadSummaryResponseDto) threads: ThreadSummaryResponseDto[];
}

/** Someone who can be mentioned: an active member of the workspace who can view the app. */
@Exclude()
export class CommentPersonDto {
  @Expose() id: string;
  @Expose() name: string;
  @Expose() email: string;
}

@Exclude()
export class CommentPeopleResponseDto {
  @Expose() @Type(() => CommentPersonDto) people: CommentPersonDto[];
}

@Exclude()
export class DeleteCommentResponseDto {
  /** True when this was the thread's last comment, so the thread was deleted with it. */
  @Expose() threadDeleted: boolean;
}
