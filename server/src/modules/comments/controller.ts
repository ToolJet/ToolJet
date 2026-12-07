import { Controller, Delete, Get, NotImplementedException, Patch, Post } from '@nestjs/common';
import { InitModule } from '@modules/app/decorators/init-module';
import { InitFeature } from '@modules/app/decorators/init-feature.decorator';
import { MODULES } from '@modules/app/constants/modules';
import { FEATURE_KEY } from './constants';

/** Comments are an enterprise feature: every route answers 501 in the Community Edition. */
@InitModule(MODULES.APP_COMMENTS)
@Controller()
export class CommentsController {
  @InitFeature(FEATURE_KEY.LIST_THREADS)
  @Get('apps/:id/comment-threads')
  listThreads(): never {
    throw new NotImplementedException();
  }

  @InitFeature(FEATURE_KEY.CREATE_THREAD)
  @Post('apps/:id/comment-threads')
  createThread(): never {
    throw new NotImplementedException();
  }

  @InitFeature(FEATURE_KEY.GET_THREAD)
  @Get('comment-threads/:threadId')
  getThread(): never {
    throw new NotImplementedException();
  }

  @InitFeature(FEATURE_KEY.UPDATE_THREAD_STATUS)
  @Patch('comment-threads/:threadId/status')
  updateThreadStatus(): never {
    throw new NotImplementedException();
  }

  @InitFeature(FEATURE_KEY.UPDATE_THREAD_ANCHOR)
  @Patch('comment-threads/:threadId/anchor')
  updateThreadAnchor(): never {
    throw new NotImplementedException();
  }

  @InitFeature(FEATURE_KEY.DELETE_THREAD)
  @Delete('comment-threads/:threadId')
  deleteThread(): never {
    throw new NotImplementedException();
  }

  @InitFeature(FEATURE_KEY.CREATE_COMMENT)
  @Post('comment-threads/:threadId/comments')
  createComment(): never {
    throw new NotImplementedException();
  }

  @InitFeature(FEATURE_KEY.UPDATE_COMMENT)
  @Patch('comments/:commentId')
  updateComment(): never {
    throw new NotImplementedException();
  }

  @InitFeature(FEATURE_KEY.DELETE_COMMENT)
  @Delete('comments/:commentId')
  deleteComment(): never {
    throw new NotImplementedException();
  }
}
