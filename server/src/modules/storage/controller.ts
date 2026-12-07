import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  NotImplementedException,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { InitModule } from '@modules/app/decorators/init-module';
import { MODULES } from '@modules/app/constants/modules';
import { User } from '@modules/app/decorators/user.decorator';
import { JwtAuthGuard } from '@modules/session/guards/jwt-auth.guard';
import { StorageService } from './service';
import { StorageConnectionInput, StorageFileUpdateInput, StorageSelection, StorageSettingsInput } from './types';

type EnvironmentQuery = { environmentId?: string };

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
    return this.storageService.updateSettings(user.organizationId, body);
  }

  @UseGuards(JwtAuthGuard)
  @Get('connection')
  async getConnection(@User() user): Promise<unknown> {
    return this.storageService.getConnection(user.organizationId);
  }

  @UseGuards(JwtAuthGuard)
  @Get('connection/sources')
  async listConnectionSources(@User() user): Promise<unknown> {
    return this.storageService.listConnectionSources(user.organizationId);
  }

  @UseGuards(JwtAuthGuard)
  @Put('connection')
  async saveConnection(@User() user, @Body() body: StorageConnectionInput): Promise<unknown> {
    return this.storageService.saveConnection(user.organizationId, body);
  }

  @UseGuards(JwtAuthGuard)
  @HttpCode(200)
  @Post('connection/test')
  async testConnection(@User() user): Promise<unknown> {
    return this.storageService.testConnection(user.organizationId);
  }

  @UseGuards(JwtAuthGuard)
  @HttpCode(204)
  @Delete('connection')
  async deleteConnection(@User() user): Promise<void> {
    return this.storageService.deleteConnection(user.organizationId);
  }

  @UseGuards(JwtAuthGuard)
  @Get('files')
  async listFiles(@User() user, @Query() query: EnvironmentQuery & { prefix?: string }): Promise<unknown> {
    return this.storageService.listFiles(user.organizationId, query?.environmentId, { prefix: query?.prefix });
  }

  @UseGuards(JwtAuthGuard)
  @Post('files')
  async uploadFile(@User() user, @Query() query: EnvironmentQuery, ..._rest: unknown[]): Promise<unknown> {
    throw new NotImplementedException();
  }

  @UseGuards(JwtAuthGuard)
  @Post('folders')
  async createFolder(
    @User() user,
    @Query() query: EnvironmentQuery,
    @Body() body: { prefix: string }
  ): Promise<unknown> {
    return this.storageService.createFolder(user.organizationId, query?.environmentId, body?.prefix);
  }

  @UseGuards(JwtAuthGuard)
  @Get('files/content')
  async downloadFile(
    @User() user,
    @Query() query: EnvironmentQuery & { key: string },
    ..._rest: unknown[]
  ): Promise<unknown> {
    return this.storageService.getFileContent(user.organizationId, query?.environmentId, query?.key);
  }

  @UseGuards(JwtAuthGuard)
  @Patch('files')
  async updateFile(
    @User() user,
    @Query() query: EnvironmentQuery,
    @Body() body: StorageFileUpdateInput,
    ..._rest: unknown[]
  ): Promise<unknown> {
    return this.storageService.updateFile(user.organizationId, query?.environmentId, body, false);
  }

  @UseGuards(JwtAuthGuard)
  @HttpCode(200)
  @Post('files/delete')
  async deleteFiles(@User() user, @Query() query: EnvironmentQuery, @Body() body: StorageSelection): Promise<unknown> {
    return this.storageService.deleteFiles(user.organizationId, query?.environmentId, body);
  }

  @UseGuards(JwtAuthGuard)
  @HttpCode(200)
  @Post('files/visibility')
  async setFilesPublic(
    @User() user,
    @Query() query: EnvironmentQuery,
    @Body() body: StorageSelection & { isPublic: boolean }
  ): Promise<unknown> {
    return this.storageService.setFilesPublic(user.organizationId, query?.environmentId, body, body?.isPublic);
  }
}
