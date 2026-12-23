import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import { InitModule } from '@modules/app/decorators/init-module';
import { InitFeature } from '@modules/app/decorators/init-feature.decorator';
import { MODULES } from '@modules/app/constants/modules';
import { User } from '@modules/app/decorators/user.decorator';
import { User as UserEntity } from '@entities/user.entity';
import { JwtAuthGuard } from '@modules/session/guards/jwt-auth.guard';
import { FeatureAbilityGuard } from '../ability/guard';
import { FEATURE_KEY } from '../constants';
import { SuggestionsService } from './suggestions.service';
import { SuggestionThrottlerGuard } from './suggestion-throttler.guard';
import { CreateSuggestionDto } from './dto/suggestion.dto';

@InitModule(MODULES.GLOBAL_DATA_SOURCE)
@UseGuards(JwtAuthGuard, FeatureAbilityGuard, SuggestionThrottlerGuard)
@Controller('data-sources')
export class SuggestionsController {
  constructor(private readonly suggestionsService: SuggestionsService) {}

  @InitFeature(FEATURE_KEY.SUGGEST)
  @Post('suggestions')
  async create(@Body() dto: CreateSuggestionDto, @User() user: UserEntity): Promise<void> {
    await this.suggestionsService.create(dto, { email: user.email, organizationId: user.organizationId });
  }
}
