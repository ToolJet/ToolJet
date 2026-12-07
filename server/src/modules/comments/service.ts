import { Injectable, NotImplementedException } from '@nestjs/common';
import { App } from '@entities/app.entity';
import { User } from '@entities/user.entity';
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

/**
 * Comments are an EE/Cloud feature; the CE build only carries this contract. Thread and comment ids reaching these
 * methods were already resolved inside the caller's workspace by ValidateCommentThreadGuard.
 * `canModerate`: the caller may delete other people's threads and comments (workspace admins).
 */
@Injectable()
export class CommentsService {
  async listThreads(_app: App, _query: ListThreadsQueryDto): Promise<ThreadListResponseDto> {
    throw new NotImplementedException();
  }

  async createThread(_app: App, _user: User, _dto: CreateThreadDto): Promise<ThreadDetailResponseDto> {
    throw new NotImplementedException();
  }

  async getThread(_threadId: string): Promise<ThreadDetailResponseDto> {
    throw new NotImplementedException();
  }

  async updateThreadStatus(_threadId: string, _dto: UpdateThreadStatusDto): Promise<ThreadResponseDto> {
    throw new NotImplementedException();
  }

  async updateThreadAnchor(_threadId: string, _dto: ThreadAnchorDto): Promise<ThreadResponseDto> {
    throw new NotImplementedException();
  }

  async deleteThread(_threadId: string, _user: User, _canModerate: boolean): Promise<void> {
    throw new NotImplementedException();
  }

  async createComment(_threadId: string, _user: User, _dto: CommentBodyDto): Promise<CommentResponseDto> {
    throw new NotImplementedException();
  }

  async updateComment(_commentId: string, _user: User, _dto: CommentBodyDto): Promise<CommentResponseDto> {
    throw new NotImplementedException();
  }

  async deleteComment(_commentId: string, _user: User, _canModerate: boolean): Promise<DeleteCommentResponseDto> {
    throw new NotImplementedException();
  }

  async listPeople(_app: App, _query: PeopleQueryDto): Promise<CommentPeopleResponseDto> {
    throw new NotImplementedException();
  }
}
