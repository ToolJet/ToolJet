import { Body, Controller, Delete, Get, Param, Patch, Post, Query, UseGuards, UseInterceptors } from '@nestjs/common';
import { JwtAuthGuard } from '@modules/session/guards/jwt-auth.guard';
import { InitModule } from '@modules/app/decorators/init-module';
import { InitFeature } from '@modules/app/decorators/init-feature.decorator';
import { MODULES } from '@modules/app/constants/modules';
import { FEATURE_KEY } from './constants';
import { FeatureAbilityGuard } from './ability/guard';
import { DataQueryFoldersService } from './service';
import { IDataQueryFoldersController } from './interfaces/IController';
import { GitDirtyFlagInterceptor } from '@modules/git-sync-configs/interceptors/git-dirty-flag.interceptor';
import { MarksQueryFolderDirty } from '@modules/git-sync-configs/decorators/marks-git-dirty.decorator';
import { GitSyncQueryFolderEditGuard } from '@modules/data-query-folders/guards/git-sync-query-folder-edit.guard';
import { BatchReorderDto, CreateFolderDto, DeleteFolderDto, RenameFolderDto, ReorderDto } from './dto';

@InitModule(MODULES.DATA_QUERY_FOLDERS)
@UseGuards(JwtAuthGuard, FeatureAbilityGuard)
@Controller('data-query-folders')
export class DataQueryFoldersController implements IDataQueryFoldersController {
  constructor(protected dataQueryFoldersService: DataQueryFoldersService) {}

  @InitFeature(FEATURE_KEY.CREATE)
  @UseInterceptors(GitDirtyFlagInterceptor)
  @UseGuards(GitSyncQueryFolderEditGuard)
  @MarksQueryFolderDirty()
  @Post()
  async createFolder(@Body() _dto: CreateFolderDto): Promise<any> {
    throw new Error('Method not implemented.');
  }

  @InitFeature(FEATURE_KEY.GET)
  @Get()
  async getFolders(@Query('appVersionId') appVersionId: string): Promise<any> {
    return this.dataQueryFoldersService.getFolders(appVersionId);
  }

  // Static PATCH routes MUST be registered before parameterized /:id route
  // otherwise Express matches /:id first (e.g., id = "reorder")
  @InitFeature(FEATURE_KEY.REORDER)
  @UseInterceptors(GitDirtyFlagInterceptor)
  @UseGuards(GitSyncQueryFolderEditGuard)
  @MarksQueryFolderDirty()
  @Patch('/reorder')
  async reorder(@Body() _dto: ReorderDto): Promise<void> {
    throw new Error('Method not implemented.');
  }

  @InitFeature(FEATURE_KEY.REORDER)
  @UseInterceptors(GitDirtyFlagInterceptor)
  @UseGuards(GitSyncQueryFolderEditGuard)
  @MarksQueryFolderDirty()
  @Patch('/batch-reorder')
  async batchReorder(@Body() _dto: BatchReorderDto): Promise<void> {
    throw new Error('Method not implemented.');
  }

  @InitFeature(FEATURE_KEY.UPDATE)
  @UseInterceptors(GitDirtyFlagInterceptor)
  @UseGuards(GitSyncQueryFolderEditGuard)
  @MarksQueryFolderDirty()
  @Patch('/:id')
  async renameFolder(@Param('id') _id: string, @Body() _dto: RenameFolderDto): Promise<any> {
    throw new Error('Method not implemented.');
  }

  @InitFeature(FEATURE_KEY.DELETE)
  @UseInterceptors(GitDirtyFlagInterceptor)
  @UseGuards(GitSyncQueryFolderEditGuard)
  @MarksQueryFolderDirty()
  @Delete('/:id')
  async deleteFolder(@Param('id') _id: string, @Body() _dto: DeleteFolderDto): Promise<void> {
    throw new Error('Method not implemented.');
  }
}
