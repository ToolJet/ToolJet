import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { DataSourceSuggestion } from '@entities/data_source_suggestion.entity';
import { getTooljetEdition } from '@helpers/utils.helper';
import { TOOLJET_EDITIONS } from '@modules/app/constants';
import { CreateSuggestionDto } from './dto/suggestion.dto';

@Injectable()
export class SuggestionsService {
  constructor(
    @InjectRepository(DataSourceSuggestion)
    private readonly suggestionsRepository: Repository<DataSourceSuggestion>
  ) {}

  async create(dto: CreateSuggestionDto, user: { email: string; organizationId: string }): Promise<void> {
    if (getTooljetEdition() !== TOOLJET_EDITIONS.Cloud) {
      // Task 2 relays this to Cloud instead; for now there is nowhere to save it.
      throw new ServiceUnavailableException('Unable to save this suggestion right now.');
    }

    await this.suggestionsRepository.save(
      this.suggestionsRepository.create({
        suggestionText: dto.suggestion_text,
        email: user.email,
        organizationId: user.organizationId,
        instanceId: null,
      })
    );
  }
}
