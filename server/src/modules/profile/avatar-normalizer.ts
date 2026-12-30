import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { extname } from 'node:path';
import { detectAvatarImageType } from '@modules/files/avatar-image-type';
import {
  MAX_AVATAR_FILE_SIZE,
  MAX_AVATAR_FRAME_PIXELS,
  MAX_AVATAR_FRAMES,
  MAX_AVATAR_TOTAL_PIXELS,
  MAX_NORMALIZED_AVATAR_SIZE,
} from './constants';
import { animatedPngWorker } from './animated-png-worker';
import { AvatarUploadError } from './avatar-upload-error';
import { isAnimatedPng } from './png-chunks';

// The server's CommonJS resolver loads Sharp's callable export, while TypeScript sees its ESM declarations.
const sharp: typeof import('sharp').default = createRequire(__filename)('sharp');

export async function normalizeAvatar(data: Buffer, originalName: string): Promise<{ data: Buffer; filename: string }> {
  const imageType = detectAvatarImageType(data);
  if (!imageType || data.length > MAX_AVATAR_FILE_SIZE) {
    throw new AvatarUploadError('AVATAR_INVALID_IMAGE');
  }

  const extension = extname(originalName || '')
    .slice(1)
    .toLowerCase();
  if (
    extension !== imageType.extension &&
    extension !== imageType.format &&
    !(extension === 'apng' && imageType.format === 'png')
  ) {
    throw new AvatarUploadError('AVATAR_FORMAT_MISMATCH');
  }

  let normalized: Buffer;
  try {
    // Sharp only reads the default image from APNGs.
    if (imageType.format === 'png' && isAnimatedPng(data)) normalized = await animatedPngWorker.normalize(data);

    if (!normalized) {
      const image = sharp(data, { animated: true, failOn: 'warning', limitInputPixels: MAX_AVATAR_TOTAL_PIXELS });
      const metadata = await image.metadata();
      const frames = metadata.pages ?? 1;
      const pixelsPerFrame = metadata.width * (metadata.pageHeight ?? metadata.height);

      if (
        metadata.format !== imageType.format ||
        !pixelsPerFrame ||
        pixelsPerFrame > MAX_AVATAR_FRAME_PIXELS ||
        frames > MAX_AVATAR_FRAMES ||
        pixelsPerFrame * frames > MAX_AVATAR_TOTAL_PIXELS
      ) {
        throw new AvatarUploadError('AVATAR_IMAGE_LIMITS');
      }

      if (extension === 'apng') throw new AvatarUploadError('AVATAR_FORMAT_MISMATCH');
      if (frames === 1) image.autoOrient();
      normalized = await image.toFormat(imageType.format).toBuffer();
    }
  } catch (error) {
    if (error instanceof AvatarUploadError) throw error;
    throw new AvatarUploadError('AVATAR_INVALID_IMAGE');
  }

  if (normalized.length > MAX_NORMALIZED_AVATAR_SIZE) {
    throw new AvatarUploadError('AVATAR_IMAGE_LIMITS');
  }

  return { data: normalized, filename: `${randomUUID()}.${imageType.extension}` };
}
