import { Readable } from 'stream';
import { getFile } from '../lib/operations';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0xff, 0xfe]);

const clientWith = (contentType: string | undefined, chunks: Buffer[]) => {
  const file = {
    getMetadata: jest.fn().mockResolvedValue([{ contentType }]),
    createReadStream: jest.fn(() => Readable.from(chunks)),
  };
  const bucket = { file: jest.fn(() => file) };
  return { client: { bucket: jest.fn(() => bucket) }, bucket, file };
};

describe('gcs getFile', () => {
  it('should return an image as base64 with its content type', async () => {
    const { client, bucket } = clientWith('image/png', [PNG]);

    const result = await getFile(client, { bucket: 'docs', file: 'scan.png' });

    expect(result).toMatchObject({ ContentType: 'image/png', Body: PNG.toString('base64'), BodyEncoding: 'base64' });
    expect(client.bucket).toHaveBeenCalledWith('docs');
    expect(bucket.file).toHaveBeenCalledWith('scan.png');
  });

  it('should keep a text file as a UTF-8 string', async () => {
    const { client } = clientWith('text/csv', [Buffer.from('a,b\n1,2', 'utf-8')]);

    await expect(getFile(client, { bucket: 'docs', file: 'rows.csv' })).resolves.toMatchObject({
      ContentType: 'text/csv',
      Body: 'a,b\n1,2',
      BodyEncoding: 'utf-8',
    });
  });

  it('should decide from the bytes when the file has no content type', async () => {
    const { client } = clientWith(undefined, [PNG]);

    await expect(getFile(client, { bucket: 'docs', file: 'blob' })).resolves.toMatchObject({ BodyEncoding: 'base64' });
  });
});
