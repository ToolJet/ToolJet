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

  it('should return base64 for a PDF content type even when the bytes are valid UTF-8', async () => {
    const bytes = Buffer.from('looks like text', 'utf-8');
    const client = clientReturning({ ContentType: 'application/pdf' }, [bytes]);

    await expect(getObject(client, { bucket: 'docs', key: 'a.pdf' } as never)).resolves.toMatchObject({
      Body: bytes.toString('base64'),
      BodyEncoding: 'base64',
    });
  });

  it('should read text bytes as UTF-8 when there is no content type', async () => {
    const client = clientReturning({}, [Buffer.from('a,b\n1,2', 'utf-8')]);

    await expect(getObject(client, { bucket: 'docs', key: 'rows' } as never)).resolves.toMatchObject({
      Body: 'a,b\n1,2',
      BodyEncoding: 'utf-8',
    });
  });

  it('should read an octet-stream CSV as text', async () => {
    const client = clientReturning({ ContentType: 'binary/octet-stream' }, [Buffer.from('a,b\n1,2', 'utf-8')]);

    await expect(getObject(client, { bucket: 'docs', key: 'rows.csv' } as never)).resolves.toMatchObject({
      BodyEncoding: 'utf-8',
    });
  });

  it('should reject an over-limit binary object without reading the body', async () => {
    const body = Readable.from([Buffer.from('x')]);
    const client = {
      send: jest
        .fn()
        .mockResolvedValue({ ContentType: 'application/pdf', ContentLength: 30 * 1024 * 1024, Body: body }),
    } as unknown as S3Client;

    await expect(getObject(client, { bucket: 'docs', key: 'big.pdf' } as never)).rejects.toThrow(
      'binary objects over 25 MB cannot be read through this query'
    );
    expect(body.readableFlowing).toBeNull();
  });

  it('should still read an over-limit text object', async () => {
    const client = clientReturning({ ContentType: 'text/csv', ContentLength: 30 * 1024 * 1024 }, [Buffer.from('a,b')]);

    await expect(getObject(client, { bucket: 'docs', key: 'big.csv' } as never)).resolves.toMatchObject({
      Body: 'a,b',
      BodyEncoding: 'utf-8',
    });
  });

  it('should still read an over-limit object with a generic type, letting the bytes decide', async () => {
    const client = clientReturning({ ContentType: 'binary/octet-stream', ContentLength: 30 * 1024 * 1024 }, [
      Buffer.from('a,b'),
    ]);

    await expect(getObject(client, { bucket: 'docs', key: 'big.csv' } as never)).resolves.toMatchObject({
      Body: 'a,b',
      BodyEncoding: 'utf-8',
    });
  });
});
