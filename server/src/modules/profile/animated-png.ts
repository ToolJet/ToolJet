import { ColorType, decode, decodeFrames, encode, readHeader } from '@jimp/pngjs';
import { crc32 } from 'node:zlib';
import {
  MAX_AVATAR_FRAME_PIXELS,
  MAX_AVATAR_FRAMES,
  MAX_AVATAR_TOTAL_PIXELS,
  MAX_NORMALIZED_AVATAR_SIZE,
} from './constants';

import { AvatarUploadError } from './avatar-upload-error';
import { pngChunks, PNG_CHUNK_OVERHEAD, PNG_SIGNATURE_SIZE } from './png-chunks';

const PIXEL_CHUNKS = new Set(['IHDR', 'PLTE', 'tRNS', 'acTL', 'fcTL', 'IDAT', 'fdAT', 'IEND']);

function makeChunk(type: string, data: Buffer): Buffer {
  const chunk = Buffer.alloc(data.length + PNG_CHUNK_OVERHEAD);
  chunk.writeUInt32BE(data.length);
  chunk.write(type, 4, 'ascii');
  data.copy(chunk, 8);
  chunk.writeUInt32BE(crc32(chunk.subarray(4, -4)), chunk.length - 4);
  return chunk;
}

export function normalizeAnimatedPng(png: Buffer): Buffer | undefined {
  let animation: Buffer | undefined;
  let hasSeparateDefaultImage = false;
  const pixelChunks = [png.subarray(0, PNG_SIGNATURE_SIZE)];
  const frameTimings: Buffer[] = [];
  for (const chunk of pngChunks(png)) {
    if (PIXEL_CHUNKS.has(chunk.type)) pixelChunks.push(chunk.bytes);
    if (chunk.type === 'acTL') animation = chunk.data;
    if (chunk.type === 'fcTL') {
      if (chunk.data.length !== 26 || frameTimings.length >= MAX_AVATAR_FRAMES) {
        throw new AvatarUploadError('AVATAR_IMAGE_LIMITS');
      }
      frameTimings.push(chunk.data.subarray(20, 24));
    }
    if (chunk.type === 'IDAT' && frameTimings.length === 0) hasSeparateDefaultImage = true;
  }

  if (!animation) return undefined;

  const { width, height } = readHeader(png);
  const frameCount = frameTimings.length;
  const pixelsPerFrame = width * height;
  if (
    animation.length !== 8 ||
    !frameCount ||
    animation.readUInt32BE(0) !== frameCount ||
    pixelsPerFrame > MAX_AVATAR_FRAME_PIXELS ||
    pixelsPerFrame * (frameCount + Number(hasSeparateDefaultImage)) > MAX_AVATAR_TOTAL_PIXELS
  ) {
    throw new AvatarUploadError('AVATAR_IMAGE_LIMITS');
  }

  // Decode only the chunks needed for pixels and animation. The decoder need not inflate metadata.
  const pixelData = Buffer.concat(pixelChunks);
  const { frames, plays } = decodeFrames(pixelData, { maxFrames: frameCount });
  if (frames.length !== frameCount || plays === undefined) {
    throw new AvatarUploadError('AVATAR_INVALID_IMAGE');
  }

  const output = [png.subarray(0, PNG_SIGNATURE_SIZE)];
  let size = PNG_SIGNATURE_SIZE;
  const append = (chunk: Buffer) => {
    size += chunk.length;
    if (size > MAX_NORMALIZED_AVATAR_SIZE) throw new AvatarUploadError('AVATAR_IMAGE_LIMITS');
    output.push(chunk);
  };

  const defaultImage = hasSeparateDefaultImage ? decode(pixelData).data : frames[0].data;
  // The codec composites each frame. Encode those full canvases as RGBA PNGs, then package
  // their new IDAT data with the original timing and loop count. Source chunks are discarded.
  const encodeFrame = (data: Uint8Array) =>
    Buffer.from(encode({ width, height, data }, { colorType: ColorType.COLOR_ALPHA, bitDepth: 8 }));
  const defaultPng = encodeFrame(defaultImage);
  const defaultChunks = [...pngChunks(defaultPng)];
  append(defaultChunks[0].bytes);
  append(makeChunk('acTL', animation));

  let sequence = 0;
  if (hasSeparateDefaultImage) {
    for (const chunk of defaultChunks) if (chunk.type === 'IDAT') append(chunk.bytes);
  }

  for (const [index, frame] of frames.entries()) {
    const control = Buffer.alloc(26);
    control.writeUInt32BE(sequence++);
    control.writeUInt32BE(width, 4);
    control.writeUInt32BE(height, 8);
    frameTimings[index].copy(control, 20);
    append(makeChunk('fcTL', control));

    const usesDefaultImage = index === 0 && !hasSeparateDefaultImage;
    const encoded = usesDefaultImage ? defaultPng : encodeFrame(frame.data);

    for (const chunk of pngChunks(encoded)) {
      if (chunk.type !== 'IDAT') continue;
      if (usesDefaultImage) {
        append(chunk.bytes);
      } else {
        const frameData = Buffer.alloc(4 + chunk.data.length);
        frameData.writeUInt32BE(sequence++);
        chunk.data.copy(frameData, 4);
        append(makeChunk('fdAT', frameData));
      }
    }
  }

  append(makeChunk('IEND', Buffer.alloc(0)));
  return Buffer.concat(output, size);
}
