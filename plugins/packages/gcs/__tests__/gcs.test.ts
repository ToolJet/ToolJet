import { Readable } from 'stream';
import { getFile } from '../lib/operations';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0xff, 0xfe]);

const clientWith = (contentType: string | undefined, chunks: Buffer[], size?: string) => {
  const file = {
    getMetadata: jest.fn().mockResolvedValue([{ contentType, size }]),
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

  it('should return only the content type and body fields', async () => {
    const { client } = clientWith('text/plain', [Buffer.from('x')]);

    const result = await getFile(client, { bucket: 'docs', file: 'a.txt' });

    expect(Object.keys(result).sort()).toEqual(['Body', 'BodyEncoding', 'ContentType']);
  });

  it('should read an octet-stream CSV as text', async () => {
    const { client } = clientWith('application/octet-stream', [Buffer.from('a,b\n1,2', 'utf-8')]);

    await expect(getFile(client, { bucket: 'docs', file: 'rows.csv' })).resolves.toMatchObject({
      Body: 'a,b\n1,2',
      BodyEncoding: 'utf-8',
    });
  });

  it('should reject an over-limit binary file without reading it', async () => {
    const { client, file } = clientWith('application/pdf', [PNG], String(30 * 1024 * 1024));

    await expect(getFile(client, { bucket: 'docs', file: 'big.pdf' })).rejects.toThrow(
      'binary objects over 25 MB cannot be read through this query'
    );
    expect(file.createReadStream).not.toHaveBeenCalled();
  });

  it('should still read an over-limit text file', async () => {
    const { client } = clientWith('text/csv', [Buffer.from('a,b')], String(30 * 1024 * 1024));

    await expect(getFile(client, { bucket: 'docs', file: 'big.csv' })).resolves.toMatchObject({ Body: 'a,b' });
  });

  it('should still read an over-limit file with a generic type, letting the bytes decide', async () => {
    const { client } = clientWith('application/octet-stream', [Buffer.from('a,b')], String(30 * 1024 * 1024));

    await expect(getFile(client, { bucket: 'docs', file: 'big.csv' })).resolves.toMatchObject({
      Body: 'a,b',
      BodyEncoding: 'utf-8',
    });
  });
});
