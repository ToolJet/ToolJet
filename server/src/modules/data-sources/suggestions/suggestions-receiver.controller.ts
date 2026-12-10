import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import { InitModule } from '@modules/app/decorators/init-module';
import { InitFeature } from '@modules/app/decorators/init-feature.decorator';
import { MODULES } from '@modules/app/constants/modules';
import { CloudFeatureGuard } from '@modules/app/guards/cloud-feature.guard';
import { FeatureAbilityGuard } from '../ability/guard';
import { FEATURE_KEY } from '../constants';
import { SuggestionsService } from './suggestions.service';
import { SuggestionThrottlerGuard } from './suggestion-throttler.guard';
import { ReceiveSuggestionDto } from './dto/suggestion.dto';

// Cloud-only and public: self-hosted servers relay suggestions here. Sender is unverified.
@InitModule(MODULES.GLOBAL_DATA_SOURCE)
@UseGuards(CloudFeatureGuard, FeatureAbilityGuard, SuggestionThrottlerGuard)
@Controller('data-source-suggestions')
export class SuggestionsReceiverController {
  constructor(private readonly suggestionsService: SuggestionsService) {}

  @InitFeature(FEATURE_KEY.RECEIVE_SUGGESTION)
  @Post()
  async receive(@Body() dto: ReceiveSuggestionDto): Promise<void> {
    await this.suggestionsService.receive(dto);
  }
}
