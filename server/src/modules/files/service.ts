import { Injectable, NotFoundException, Param, Res, StreamableFile } from '@nestjs/common';
import { Readable } from 'stream';
import { FilesRepository } from '@modules/files/repository';
import { Response } from 'express';
import { IFilesService } from '@modules/files/interfaces/IService';
import { detectAvatarImageType } from './avatar-image-type';

@Injectable()
export class FilesService implements IFilesService {
  constructor(protected readonly filesRepository: FilesRepository) {}
  async getOne(@Param('id') id: string, @Res({ passthrough: true }) response: Response) {
    const file = await this.filesRepository.getOne(id);
    if (!Buffer.isBuffer(file.data)) throw new NotFoundException();
    const imageType = detectAvatarImageType(file.data);
    if (!imageType) throw new NotFoundException();

    const stream = Readable.from(file.data);

    response.set({
      'Content-Disposition': `inline; filename="avatar.${imageType.extension}"`,
      'Content-Type': imageType.mime,
      'X-Content-Type-Options': 'nosniff',
    });

    // https://docs.nestjs.com/techniques/streaming-files
    return new StreamableFile(stream);
  }
}
