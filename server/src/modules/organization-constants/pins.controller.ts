import { Body, Controller, Delete, HttpCode, Param, Post, Put, UseGuards } from '@nestjs/common';
import { User } from '@modules/app/decorators/user.decorator';
import { User as UserEntity } from '@entities/user.entity';
import { InitModule } from '@modules/app/decorators/init-module';
import { InitFeature } from '@modules/app/decorators/init-feature.decorator';
import { MODULES } from '@modules/app/constants/modules';
import { JwtAuthGuard } from '@modules/session/guards/jwt-auth.guard';
import { FeatureAbilityGuard } from './ability/guard';
import { FEATURE_KEY } from './constants';
import { ConstantPinsService } from './pins.service';
import { CreatePinsDto, ReorderPinsDto, UnpinParamsDto } from './dto/v2/pins.dto';

// Pins are a personal view of the list, so the gate is the list ability, not an edit ability.
@InitModule(MODULES.ORGANIZATION_CONSTANT)
@Controller({ path: 'organization-constants/pins', version: '2' })
export class ConstantPinsController {
  constructor(private readonly pinsService: ConstantPinsService) {}

  @UseGuards(JwtAuthGuard, FeatureAbilityGuard)
  @InitFeature(FEATURE_KEY.LIST)
  @Post()
  @HttpCode(204)
  async pin(@User() user: UserEntity, @Body() dto: CreatePinsDto): Promise<void> {
    await this.pinsService.pin(user.id, user.organizationId, dto);
  }

  @UseGuards(JwtAuthGuard, FeatureAbilityGuard)
  @InitFeature(FEATURE_KEY.LIST)
  @Put('order')
  @HttpCode(204)
  async reorder(@User() user: UserEntity, @Body() dto: ReorderPinsDto): Promise<void> {
    await this.pinsService.reorder(user.id, user.organizationId, dto);
  }

  @UseGuards(JwtAuthGuard, FeatureAbilityGuard)
  @InitFeature(FEATURE_KEY.LIST)
  @Delete(':constant_id')
  @HttpCode(204)
  async unpin(@User() user: UserEntity, @Param() params: UnpinParamsDto): Promise<void> {
    await this.pinsService.unpin(user.id, user.organizationId, params.constant_id);
  }
}
