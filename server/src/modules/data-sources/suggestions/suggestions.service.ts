import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import got from 'got';
import { DataSourceSuggestion } from '@entities/data_source_suggestion.entity';
import { Metadata } from '@entities/metadata.entity';
import { getTooljetEdition } from '@helpers/utils.helper';
import { TOOLJET_EDITIONS } from '@modules/app/constants';
import { CreateSuggestionDto, ReceiveSuggestionDto } from './dto/suggestion.dto';

const DEFAULT_TOOLJET_CLOUD_API_URL = 'https://app.tooljet.ai/api';
const CLOUD_REQUEST_TIMEOUT_MS = 5_000;

@Injectable()
export class SuggestionsService {
  private readonly logger = new Logger(SuggestionsService.name);

  constructor(
    @InjectRepository(DataSourceSuggestion)
    private readonly suggestionsRepository: Repository<DataSourceSuggestion>,
    @InjectRepository(Metadata)
    private readonly metadataRepository: Repository<Metadata>,
    private readonly configService: ConfigService
  ) {}

  async create(dto: CreateSuggestionDto, user: { email: string; organizationId: string }): Promise<void> {
    if (getTooljetEdition() !== TOOLJET_EDITIONS.Cloud) {
      return this.relayToCloud(dto.suggestion_text, user.email);
    }

    await this.insert({ suggestionText: dto.suggestion_text, email: user.email, organizationId: user.organizationId });
  }

  async receive(dto: ReceiveSuggestionDto): Promise<void> {
    await this.insert({ suggestionText: dto.suggestion_text, email: dto.email, instanceId: dto.instance_id });
  }

  // Own method so specs can stub the network hop without mocking got.
  async postToCloud(url: string, body: Record<string, string>): Promise<number> {
    const response = await got.post(url, {
      json: body,
      timeout: { request: CLOUD_REQUEST_TIMEOUT_MS },
      // A retried POST can save twice; a redirect means the Cloud host moved.
      retry: { limit: 0 },
      followRedirect: false,
      throwHttpErrors: false,
    });
    return response.statusCode;
  }

  private async relayToCloud(suggestionText: string, email: string): Promise<void> {
    const baseUrl = this.configService.get<string>('TOOLJET_CLOUD_API_URL') || DEFAULT_TOOLJET_CLOUD_API_URL;
    const url = `${baseUrl.replace(/\/+$/, '')}/data-source-suggestions`;

    let failure: string;
    try {
      const [metadata] = await this.metadataRepository.find({ take: 1 });
      if (!metadata) throw new Error('instance metadata not found');
      const status = await this.postToCloud(url, {
        suggestion_text: suggestionText,
        instance_id: metadata.id,
        email,
      });
      if (status === 201) return;
      failure = `Cloud answered ${status}`;
    } catch (error: unknown) {
      failure = error instanceof Error ? error.message : String(error);
    }

    this.logger.warn(`Data source suggestion not sent to ${url}: ${failure}`);
    throw new ServiceUnavailableException('Unable to send this suggestion right now.');
  }

  private async insert(row: Partial<DataSourceSuggestion>): Promise<void> {
    await this.suggestionsRepository.save(
      this.suggestionsRepository.create({ instanceId: null, organizationId: null, ...row })
    );
  }
}
