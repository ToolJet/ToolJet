import { decode, decodeFrames } from '@jimp/pngjs';
import { normalizeAvatar } from '@modules/profile/avatar-normalizer';
import { animatedPngWorker } from '@modules/profile/animated-png-worker';
import { createRequire } from 'node:module';

const sharp: typeof import('sharp').default = createRequire(__filename)('sharp');

const redImage = { create: { width: 2, height: 2, channels: 4 as const, background: '#ff000080' } };

describe('normalizeAvatar', () => {
  afterAll(() => animatedPngWorker.onModuleDestroy());

  it.each(['jpeg', 'png', 'gif', 'webp'] as const)('encodes %s under a generated name', async (format) => {
    const input = await sharp(redImage).toFormat(format).toBuffer();
    const result = await normalizeAvatar(input, `profile.photo.${format.toUpperCase()}`);
    const extension = format === 'jpeg' ? 'jpg' : format;

    expect(result.filename).toMatch(new RegExp(`^[a-f0-9-]{36}\\.${extension}$`));
    expect((await sharp(result.data).metadata()).format).toBe(format);
  });

  it('removes trailing data from a PNG and preserves transparency', async () => {
    const input = await sharp(redImage).png().toBuffer();
    const marker = Buffer.from('inert trailing marker');
    const result = await normalizeAvatar(Buffer.concat([input, marker]), 'portrait.png');

    expect(result.data.includes(marker)).toBe(false);
    expect(await sharp(result.data).raw().toBuffer()).toEqual(await sharp(input).raw().toBuffer());
  });

  it('rejects unrecognized, corrupt and mismatched images', async () => {
    const png = await sharp(redImage).png().toBuffer();

    await expect(normalizeAvatar(Buffer.from('not an image'), 'portrait.png')).rejects.toMatchObject({ status: 400 });
    await expect(normalizeAvatar(png.subarray(0, 24), 'portrait.png')).rejects.toMatchObject({ status: 400 });
    await expect(normalizeAvatar(png, 'portrait.jpg')).rejects.toMatchObject({ status: 400 });
  });

  it('applies JPEG orientation before stripping metadata', async () => {
    const input = await sharp({ create: { ...redImage.create, width: 3 } })
      .jpeg()
      .withMetadata({ orientation: 6 })
      .toBuffer();
    const result = await normalizeAvatar(input, 'portrait.jpg');
    const metadata = await sharp(result.data).metadata();

    expect(metadata).toMatchObject({ width: 2, height: 3 });
    expect(metadata.exif).toBeUndefined();
  });

  it.each(['gif', 'webp'] as const)('preserves %s animation timing and looping', async (format) => {
    const red = await sharp(redImage).png().toBuffer();
    const blue = await sharp({ create: { ...redImage.create, background: 'blue' } })
      .png()
      .toBuffer();
    const input = await sharp([red, blue], { join: { animated: true } })
      .toFormat(format, { delay: [100, 200], loop: 3 })
      .toBuffer();
    const result = await normalizeAvatar(input, `portrait.${format}`);

    expect(await sharp(result.data, { animated: true }).metadata()).toMatchObject({
      pages: 2,
      delay: [100, 200],
      loop: 3,
    });
  });

  it('preserves APNG pixels, timing and loop count while removing trailing data', async () => {
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACGFjVEwAAAACAAAAA2qEwsoAAAAaZmNUTAAAAAAAAAABAAAAAQAAAAAAAAAAAGQD6AAAs35jzQAAAA1JREFUeJxj+M/A0AAABIEBgCxVzrAAAAAaZmNUTAAAAAEAAAABAAAAAQAAAAAAAAAAAMgD6AAAndr7jgAAABFmZEFUAAAAAnicY2Bg+P8fAAMCAf/1e6XXAAAAAElFTkSuQmCC',
      'base64'
    );
    const marker = Buffer.from('inert APNG trailing marker');
    const first = normalizeAvatar(Buffer.concat([png, marker]), 'portrait.png');
    await expect(normalizeAvatar(png, 'portrait.png')).rejects.toMatchObject({
      status: 503,
      code: 'AVATAR_PROCESSING_UNAVAILABLE',
    });
    const result = await first;

    expect(decodeFrames(result.data)).toMatchObject({ plays: 3, frames: decodeFrames(png).frames });
    expect(result.data.includes(marker)).toBe(false);
  });

  it('keeps the APNG default still image separate from its animation', async () => {
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACGFjVEwAAAACAAAAAPONk3AAAAANSURBVHicY2D4z/AfAAQBAf9x60flAAAAGmZjVEwAAAAAAAAAAQAAAAEAAAAAAAAAAABkA+gAALN+Y80AAAARZmRBVAAAAAF4nGP4z8DQAAAEgQGAQzhFEgAAABpmY1RMAAAAAgAAAAEAAAABAAAAAAAAAAAAyAPoAADrP8KzAAAAEWZkQVQAAAADeJxjYGD4/x8AAwIB/2h0RKEAAAAASUVORK5CYII=',
      'base64'
    );
    const result = await normalizeAvatar(png, 'portrait.apng');

    expect(decode(result.data).data).toEqual(decode(png).data);
    expect(decodeFrames(result.data)).toMatchObject({ plays: 0, frames: decodeFrames(png).frames });
  });

  it('rejects an animation with more than 120 frames', async () => {
    const red = await sharp(redImage).png().toBuffer();
    const blue = await sharp({ create: { ...redImage.create, background: 'blue' } })
      .png()
      .toBuffer();
    const frames = Array.from({ length: 121 }, (_, index) => (index % 2 ? red : blue));
    const input = await sharp(frames, { join: { animated: true } })
      .gif()
      .toBuffer();

    await expect(normalizeAvatar(input, 'portrait.gif')).rejects.toMatchObject({ status: 400 });
  });

  it('rejects an image above the decoded pixel limit', async () => {
    const input = await sharp({ create: { ...redImage.create, width: 4097, height: 4096 } })
      .png()
      .toBuffer();

    await expect(normalizeAvatar(input, 'portrait.png')).rejects.toMatchObject({ status: 400 });
  });
});
