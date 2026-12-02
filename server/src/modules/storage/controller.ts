import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { InitModule } from '@modules/app/decorators/init-module';
import { MODULES } from '@modules/app/constants/modules';
import { User } from '@modules/app/decorators/user.decorator';
import { JwtAuthGuard } from '@modules/session/guards/jwt-auth.guard';
import { StorageService } from './service';
import {
  StorageBucketCreateInput,
  StorageBucketListQuery,
  StorageBucketUpdateInput,
  StorageBucketVisibilityInput,
  StorageObjectListQuery,
  StorageObjectUpdateInput,
  StorageSettingsInput,
} from './types';

/*
  CE stub: the same routes as ee/storage/controller.ts, each answering 501 through the CE service. The EE controller
  extends this one and redeclares every route with its guards, DTOs and serialization.
*/
@InitModule(MODULES.STORAGE)
@Controller('storage')
export class StorageController {
  constructor(protected readonly storageService: StorageService) {}

  @UseGuards(JwtAuthGuard)
  @Get('settings')
  async getSettings(@User() user): Promise<unknown> {
    return this.storageService.getSettings(user.organizationId);
  }

  @UseGuards(JwtAuthGuard)
  @Patch('settings')
  async updateSettings(@User() user, @Body() body: StorageSettingsInput): Promise<unknown> {
    return this.storageService.updateSettings(user.organizationId, body, user.id);
  }

  @UseGuards(JwtAuthGuard)
  @Get('buckets')
  async listBuckets(@User() user, @Query() query: StorageBucketListQuery): Promise<unknown> {
    return this.storageService.listBuckets(user.organizationId, query?.environmentId);
  }

  @UseGuards(JwtAuthGuard)
  @Post('buckets')
  async createBucket(@User() user, @Body() body: StorageBucketCreateInput): Promise<unknown> {
    return this.storageService.createBucket(user.organizationId, body, user.id);
  }

  @UseGuards(JwtAuthGuard)
  @Patch('buckets/:id')
  async updateBucket(@User() user, @Param('id') id: string, @Body() body: StorageBucketUpdateInput): Promise<unknown> {
    return this.storageService.updateBucket(user.organizationId, id, body, user.id);
  }

  @UseGuards(JwtAuthGuard)
  @Post('buckets/:id/visibility')
  async setBucketVisibility(
    @User() user,
    @Param('id') id: string,
    @Body() body: StorageBucketVisibilityInput
  ): Promise<unknown> {
    return this.storageService.setBucketVisibility(user.organizationId, id, body, user.id);
  }

  @UseGuards(JwtAuthGuard)
  @HttpCode(204)
  @Delete('buckets/:id')
  async deleteBucket(@User() user, @Param('id') id: string, @Query() query: { force?: string }): Promise<void> {
    return this.storageService.deleteBucket(user.organizationId, id, { force: query?.force === 'true' }, user.id);
  }

  @UseGuards(JwtAuthGuard)
  @Get('buckets/:id/objects')
  async listObjects(@User() user, @Param('id') id: string, @Query() query: StorageObjectListQuery): Promise<unknown> {
    return this.storageService.listObjects(user.organizationId, id, query?.environmentId, query ?? {});
  }

  @UseGuards(JwtAuthGuard)
  @Post('buckets/:id/objects')
  async uploadObject(
    @User() user,
    @Param('id') id: string,
    @Query() query?: { environmentId?: string },
    @Body() body?: { key?: string; overwrite?: string },
    file?: { buffer: Buffer; originalname: string }
  ): Promise<unknown> {
    return this.storageService.putObject(user.organizationId, {
      bucketId: id,
      environmentId: query?.environmentId,
      key: body?.key ?? file?.originalname ?? '',
      bytes: file?.buffer ?? Buffer.alloc(0),
      uploadedBy: user.id,
      overwrite: body?.overwrite === 'true',
    });
  }

  @UseGuards(JwtAuthGuard)
  @Get('objects/:id/content')
  async downloadObject(@User() user, @Param('id') id: string, ..._rest: unknown[]): Promise<unknown> {
    return this.storageService.getObjectContent(user.organizationId, id);
  }

  @UseGuards(JwtAuthGuard)
  @Patch('objects/:id')
  async updateObject(
    @User() user,
    @Param('id') id: string,
    @Body() body: StorageObjectUpdateInput,
    ..._rest: unknown[]
  ): Promise<unknown> {
    return this.storageService.updateObject(user.organizationId, id, body ?? {}, { userId: user.id, isAdmin: false });
  }

  @UseGuards(JwtAuthGuard)
  @HttpCode(204)
  @Delete('objects/:id')
  async deleteObject(@User() user, @Param('id') id: string): Promise<void> {
    return this.storageService.deleteObject(user.organizationId, id, user.id);
  }
}
