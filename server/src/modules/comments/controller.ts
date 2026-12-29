import {
  Body,
  ClassSerializerInterceptor,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { InitModule } from '@modules/app/decorators/init-module';
import { InitFeature } from '@modules/app/decorators/init-feature.decorator';
import { MODULES } from '@modules/app/constants/modules';
import { JwtAuthGuard } from '@modules/session/guards/jwt-auth.guard';
import { AppDecorator } from '@modules/app/decorators/app.decorator';
import { User } from '@modules/app/decorators/user.decorator';
import { UserPermissionsDecorator } from '@modules/app/decorators/user-permission.decorator';
import { UserPermissions } from '@modules/ability/types';
import { User as UserEntity } from '@entities/user.entity';
import { App } from '@entities/app.entity';
import { FEATURE_KEY } from './constants';
import { FeatureAbilityGuard } from './ability/guard';
import { ValidateCommentThreadGuard } from './guards/validate-comment-thread.guard';
import { ValidCommentAppGuard } from './guards/valid-comment-app.guard';
import { CommentsService } from './service';
import {
  CommentBodyDto,
  CommentPeopleResponseDto,
  CommentResponseDto,
  CreateThreadDto,
  DeleteCommentResponseDto,
  ListThreadsQueryDto,
  PeopleQueryDto,
  ThreadAnchorDto,
  ThreadDetailResponseDto,
  ThreadListResponseDto,
  ThreadResponseDto,
  UpdateThreadStatusDto,
} from './dto';

/** Workspace admins may delete other people's threads and comments. */
const canModerate = (permissions: UserPermissions) => !!(permissions?.isAdmin || permissions?.isSuperAdmin);

/**
 * Routes on an app use ValidCommentAppGuard; routes on a thread or comment use ValidateCommentThreadGuard. Both set the app
 * that FeatureAbilityGuard checks. The CE service answers 501.
 */
@Controller()
@InitModule(MODULES.APP_COMMENTS)
@UseGuards(JwtAuthGuard)
@UseInterceptors(ClassSerializerInterceptor)
export class CommentsController {
  constructor(protected readonly commentsService: CommentsService) {}

  @Get('apps/:id/comment-threads')
  @InitFeature(FEATURE_KEY.LIST_THREADS)
  @UseGuards(ValidCommentAppGuard, FeatureAbilityGuard)
  async listThreads(@AppDecorator() app: App, @Query() query: ListThreadsQueryDto): Promise<ThreadListResponseDto> {
    return plainToInstance(ThreadListResponseDto, await this.commentsService.listThreads(app, query));
  }

  @Post('apps/:id/comment-threads')
  @InitFeature(FEATURE_KEY.CREATE_THREAD)
  @UseGuards(ValidCommentAppGuard, FeatureAbilityGuard)
  async createThread(
    @AppDecorator() app: App,
    @User() user: UserEntity,
    @Body() dto: CreateThreadDto
  ): Promise<ThreadDetailResponseDto> {
    return plainToInstance(ThreadDetailResponseDto, await this.commentsService.createThread(app, user, dto));
  }

  /** People the caller can mention in a comment on this app. */
  @Get('apps/:id/comment-people')
  @InitFeature(FEATURE_KEY.LIST_PEOPLE)
  @UseGuards(ValidCommentAppGuard, FeatureAbilityGuard)
  async listPeople(@AppDecorator() app: App, @Query() query: PeopleQueryDto): Promise<CommentPeopleResponseDto> {
    return plainToInstance(CommentPeopleResponseDto, await this.commentsService.listPeople(app, query));
  }

  @Get('comment-threads/:threadId')
  @InitFeature(FEATURE_KEY.GET_THREAD)
  @UseGuards(ValidateCommentThreadGuard, FeatureAbilityGuard)
  async getThread(@Param('threadId') threadId: string): Promise<ThreadDetailResponseDto> {
    return plainToInstance(ThreadDetailResponseDto, await this.commentsService.getThread(threadId));
  }

  @Patch('comment-threads/:threadId/status')
  @InitFeature(FEATURE_KEY.UPDATE_THREAD_STATUS)
  @UseGuards(ValidateCommentThreadGuard, FeatureAbilityGuard)
  async updateThreadStatus(
    @Param('threadId') threadId: string,
    @Body() dto: UpdateThreadStatusDto
  ): Promise<ThreadResponseDto> {
    return plainToInstance(ThreadResponseDto, await this.commentsService.updateThreadStatus(threadId, dto));
  }

  @Patch('comment-threads/:threadId/anchor')
  @InitFeature(FEATURE_KEY.UPDATE_THREAD_ANCHOR)
  @UseGuards(ValidateCommentThreadGuard, FeatureAbilityGuard)
  async updateThreadAnchor(
    @Param('threadId') threadId: string,
    @Body() dto: ThreadAnchorDto
  ): Promise<ThreadResponseDto> {
    return plainToInstance(ThreadResponseDto, await this.commentsService.updateThreadAnchor(threadId, dto));
  }

  @Delete('comment-threads/:threadId')
  @HttpCode(204)
  @InitFeature(FEATURE_KEY.DELETE_THREAD)
  @UseGuards(ValidateCommentThreadGuard, FeatureAbilityGuard)
  async deleteThread(
    @Param('threadId') threadId: string,
    @User() user: UserEntity,
    @UserPermissionsDecorator() permissions: UserPermissions
  ): Promise<void> {
    await this.commentsService.deleteThread(threadId, user, canModerate(permissions));
  }

  @Post('comment-threads/:threadId/comments')
  @InitFeature(FEATURE_KEY.CREATE_COMMENT)
  @UseGuards(ValidateCommentThreadGuard, FeatureAbilityGuard)
  async createComment(
    @Param('threadId') threadId: string,
    @User() user: UserEntity,
    @Body() dto: CommentBodyDto
  ): Promise<CommentResponseDto> {
    return plainToInstance(CommentResponseDto, await this.commentsService.createComment(threadId, user, dto));
  }

  @Patch('comments/:commentId')
  @InitFeature(FEATURE_KEY.UPDATE_COMMENT)
  @UseGuards(ValidateCommentThreadGuard, FeatureAbilityGuard)
  async updateComment(
    @Param('commentId') commentId: string,
    @User() user: UserEntity,
    @Body() dto: CommentBodyDto
  ): Promise<CommentResponseDto> {
    return plainToInstance(CommentResponseDto, await this.commentsService.updateComment(commentId, user, dto));
  }

  @Delete('comments/:commentId')
  @InitFeature(FEATURE_KEY.DELETE_COMMENT)
  @UseGuards(ValidateCommentThreadGuard, FeatureAbilityGuard)
  async deleteComment(
    @Param('commentId') commentId: string,
    @User() user: UserEntity,
    @UserPermissionsDecorator() permissions: UserPermissions
  ): Promise<DeleteCommentResponseDto> {
    return plainToInstance(
      DeleteCommentResponseDto,
      await this.commentsService.deleteComment(commentId, user, canModerate(permissions))
    );
  }
}
