import {
  ClassSerializerInterceptor,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Query,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { User } from '@modules/app/decorators/user.decorator';
import { User as UserEntity } from '@entities/user.entity';
import { InitModule } from '@modules/app/decorators/init-module';
import { InitFeature } from '@modules/app/decorators/init-feature.decorator';
import { MODULES } from '@modules/app/constants/modules';
import { JwtAuthGuard } from '@modules/session/guards/jwt-auth.guard';
import { FeatureAbilityGuard } from './ability/guard';
import { FEATURE_KEY } from './constants';
import { ConstantDependentsService } from './dependents.service';
import { ListConstantDependentsQueryDto, ListConstantDependentsResponseDto } from './dto/v2/dependents.dto';

// Same gate as the list: whoever can see a constant can see what uses it. Registered in module.ts directly, so
// the enterprise edition needs no counterpart.
@InitModule(MODULES.ORGANIZATION_CONSTANT)
@Controller({ path: 'organization-constants', version: '2' })
@UseInterceptors(ClassSerializerInterceptor)
export class ConstantDependentsController {
  constructor(private readonly dependentsService: ConstantDependentsService) {}

  @UseGuards(JwtAuthGuard, FeatureAbilityGuard)
  @InitFeature(FEATURE_KEY.LIST)
  @Get(':id/dependents')
  dependents(
    @User() user: UserEntity,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: ListConstantDependentsQueryDto
  ): Promise<ListConstantDependentsResponseDto> {
    return this.dependentsService.dependents(user, id, query);
  }
}
