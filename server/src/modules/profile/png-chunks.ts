import { AvatarUploadError } from './avatar-upload-error';

export const PNG_SIGNATURE_SIZE = 8;
export const PNG_CHUNK_OVERHEAD = 12;

export function* pngChunks(png: Buffer): Generator<{ type: string; data: Buffer; bytes: Buffer }> {
  for (let offset = PNG_SIGNATURE_SIZE; offset + PNG_CHUNK_OVERHEAD <= png.length; ) {
    const length = png.readUInt32BE(offset);
    const end = offset + length + PNG_CHUNK_OVERHEAD;
    if (end > png.length) break;

    const type = png.toString('ascii', offset + 4, offset + 8);
    yield { type, data: png.subarray(offset + 8, end - 4), bytes: png.subarray(offset, end) };
    if (type === 'IEND') return;
    offset = end;
  }

  throw new AvatarUploadError('AVATAR_INVALID_IMAGE');
}

export function isAnimatedPng(png: Buffer): boolean {
  for (const chunk of pngChunks(png)) {
    if (chunk.type === 'acTL') return true;
  }
  return false;
}
