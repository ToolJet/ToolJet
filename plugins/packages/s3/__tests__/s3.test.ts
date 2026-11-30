import { Readable } from 'stream';
import type { S3Client } from '@aws-sdk/client-s3';
import { getObject } from '../lib/operations';

const PDF = Buffer.from('%PDF-1.7\n%\xe2\xe3\xcf\xd3\nbinary', 'latin1');

const clientReturning = (output: Record<string, unknown>, chunks: Buffer[]) =>
  ({ send: jest.fn().mockResolvedValue({ ...output, Body: Readable.from(chunks) }) } as unknown as S3Client);

describe('s3 getObject', () => {
  it('should return a PDF as base64 with its content type', async () => {
    const client = clientReturning({ ContentType: 'application/pdf', ContentLength: PDF.length }, [
      PDF.subarray(0, 5),
      PDF.subarray(5),
    ]);

    const result = await getObject(client, { bucket: 'docs', key: 'invoice.pdf' } as never);

    expect(result).toMatchObject({
      ContentType: 'application/pdf',
      ContentLength: PDF.length,
      Body: PDF.toString('base64'),
      BodyEncoding: 'base64',
    });
    expect(Buffer.from((result as { Body: string }).Body, 'base64').equals(PDF)).toBe(true);
  });

  it('should keep a text object as a UTF-8 string', async () => {
    const client = clientReturning({ ContentType: 'application/json' }, [Buffer.from('{"total":12}', 'utf-8')]);

    await expect(getObject(client, { bucket: 'docs', key: 'data.json' } as never)).resolves.toMatchObject({
      Body: '{"total":12}',
      BodyEncoding: 'utf-8',
    });
  });

  it('should ask S3 for the bucket and key given', async () => {
    const client = clientReturning({ ContentType: 'text/plain' }, [Buffer.from('x')]);

    await getObject(client, { bucket: 'docs', key: 'a/b.txt' } as never);

    const command = (client.send as jest.Mock).mock.calls[0][0];
    expect(command.input).toEqual({ Bucket: 'docs', Key: 'a/b.txt' });
  });
});
