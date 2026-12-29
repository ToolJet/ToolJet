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
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { CommentAnchorType, CommentThreadStatus } from '@entities/app_comment_thread.entity';
import {
  ANCHOR_INDEX_MAX,
  CANVAS_OFFSET_Y_MAX,
  ANCHOR_TYPES,
  COMMENT_BODY_MAX_LENGTH,
  COMMENT_SEARCH_MAX_LENGTH,
  MENTIONS_MAX,
  THREAD_STATUSES,
} from '../constants';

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

  /** The element's call sites from its own outwards ("file:line:col"): which instance of a shared component it is. */
  @Expose()
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(12)
  @IsString({ each: true })
  @MaxLength(1100, { each: true })
  chain?: string[];
}

/** What the element said and was called when the pin was placed, checked before the pin is drawn on a match. */
@Exclude()
export class ElementFingerprintDto {
  @Expose()
  @IsString()
  @MaxLength(200)
  text: string;

  @Expose()
  @IsString()
  @MaxLength(200)
  label: string;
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

  @Expose()
  @IsOptional()
  @ValidateNested()
  @Type(() => ElementFingerprintDto)
  fingerprint?: ElementFingerprintDto;

  /** How many elements shared the anchor's call site (or selector) when it was placed: more than one is a list. */
  @Expose()
  @IsOptional()
  @IsInt()
  @Min(1)
  group?: number;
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
  @Max(ANCHOR_INDEX_MAX)
  anchorIndex: number;

  @IsNumber()
  @Min(0)
  @Max(100)
  offsetX: number;

  @IsNumber()
  @Min(0)
  @Max(CANVAS_OFFSET_Y_MAX)
  offsetY: number;

  /** A page reference as returned by the API: the page's co_relation_id, or its own id when its version is released. */
  @ValidateIf((anchor: ThreadAnchorDto) => anchor.pageCoRelationId != null)
  @IsUUID()
  pageCoRelationId?: string | null;

  /**
   * The page a canvas anchor sits on, when the client has no reference for it yet. The thread stores the page's
   * reference as `pageCoRelationId`; a page of this app is required.
   */
  @ValidateIf((anchor: ThreadAnchorDto) => anchor.pageId != null)
  @IsUUID()
  pageId?: string | null;

  @ValidateIf((anchor: ThreadAnchorDto) => anchor.anchorType === 'code')
  @IsString()
  @MaxLength(2048)
  route: string | null;
}

export class CommentBodyDto {
  @IsString()
  @Matches(/\S/, { message: 'body must not be empty' })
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

  /** Keeps threads with a comment containing this text, case-insensitively. */
  @IsOptional()
  @IsString()
  @MaxLength(COMMENT_SEARCH_MAX_LENGTH)
  q?: string;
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
  /** False when no version of the app has the anchored component or page any more. */
  @Expose() anchorInApp: boolean;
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
  /** Distinct users mentioned in any comment of the thread. */
  @Expose() mentionedUserIds: string[];
}

@Exclude()
export class ThreadListResponseDto {
  /** Most recent activity first. */
  @Expose() @Type(() => ThreadSummaryResponseDto) threads: ThreadSummaryResponseDto[];
}

/** Someone who can be mentioned: an active member of the workspace who can edit the app. */
@Exclude()
export class CommentPersonDto {
  @Expose() id: string;
  @Expose() name: string;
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
