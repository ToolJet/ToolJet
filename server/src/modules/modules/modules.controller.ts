import { Controller, Get, Post, Query, UseGuards, Body, NotImplementedException } from '@nestjs/common';
import { User } from '@modules/app/decorators/user.decorator';
import { JwtAuthGuard } from '@modules/session/guards/jwt-auth.guard';
import { AppCreateDto } from '@modules/apps/dto';
import { IModulesController } from '@modules/modules/IModulesController';
import { InitModule } from '@modules/app/decorators/init-module';
import { MODULES } from '@modules/app/constants/modules';
import { InitFeature } from '@modules/app/decorators/init-feature.decorator';
import { FEATURE_KEY } from '@modules/modules/constants';
import { AppDecorator as App } from '@modules/app/decorators/app.decorator';
import { App as AppEntity } from '@entities/app.entity';
import { User as UserEntity } from '@entities/user.entity';
import { ListModuleDependentsQueryDto, ListModuleDependentsResponseDto } from './dto/dependents.dto';

@InitModule(MODULES.MODULES)
@Controller('modules')
export class ModulesController implements IModulesController {
  @InitFeature(FEATURE_KEY.CREATE_MODULE)
  @UseGuards(JwtAuthGuard)
  @Post()
  async create(@User() user, @Body() appCreateDto: AppCreateDto): Promise<any> {
    throw new NotImplementedException('Not available in the community edition');
  }

  @InitFeature(FEATURE_KEY.LIST_MODULE_DEPENDENTS)
  @UseGuards(JwtAuthGuard)
  @Get(':id/dependents')
  async dependents(
    @User() user: UserEntity,
    @App() app: AppEntity,
    @Query() query: ListModuleDependentsQueryDto
  ): Promise<ListModuleDependentsResponseDto> {
    throw new NotImplementedException('Not available in the community edition');
  }
}
