import {
  GetObjectCommand,
  ListBucketsCommand,
  PutObjectCommand,
  DeleteObjectCommand,
  S3Client,
  CreateBucketCommand,
  ListObjectsV2Command,
  GetObjectCommandInput,
  PutObjectCommandInput,
  DeleteObjectCommandInput,
  CreateBucketCommandInput,
  ListObjectsV2CommandInput,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { encodeObjectBody, isTextContentType, MAX_BINARY_OBJECT_BYTES } from '@tooljet-plugins/common';
import { QueryOptions } from './types';
import { Readable } from 'stream';

export async function listBuckets(client: S3Client, options: QueryOptions | object): Promise<object> {
  const command = new ListBucketsCommand({});
  return client.send(command);
}

export async function listObjects(client: S3Client, options: QueryOptions | any): Promise<object> {
  const params: ListObjectsV2CommandInput = {
    Bucket: options['bucket'],
    Prefix: options['prefix'],
    MaxKeys: options['maxKeys'],
    StartAfter: options['offset'],
    ContinuationToken: options['continuationToken'],
  };

  const command = new ListObjectsV2Command(params);
  return client.send(command);
}

export async function signedUrlForGet(client: S3Client, options: QueryOptions): Promise<object> {
  const params: GetObjectCommandInput = {
    Bucket: options.bucket,
    Key: options.key,
  };

  const command = new GetObjectCommand(params);
  const url = await getSignedUrl(client as unknown as Parameters<typeof getSignedUrl>[0], command, {
    expiresIn: options.expiresIn || 3600,
  });
  return { url };
}

export async function createBucket(client: S3Client, options: QueryOptions): Promise<object> {
  const params: CreateBucketCommandInput = {
    Bucket: options.bucket,
  };

  const command = new CreateBucketCommand(params);
  return await client.send(command);
}

const streamToBuffer = (stream: Readable): Promise<Buffer> =>
  new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    stream.on('data', (chunk: Buffer | string) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
    stream.on('error', reject);
    stream.on('end', () => resolve(Buffer.concat(chunks)));
  });

export async function getObject(client: S3Client, options: QueryOptions): Promise<object> {
  const params: GetObjectCommandInput = {
    Bucket: options.bucket,
    Key: options.key,
  };

  const data = await client.send(new GetObjectCommand(params));
  const size = Number(data.ContentLength ?? 0);
  if (size > MAX_BINARY_OBJECT_BYTES && !isTextContentType(data.ContentType)) {
    throw new Error(
      `Object is ${Math.round(
        size / 1024 / 1024
      )} MB; binary objects over 25 MB cannot be read through this query. Use a signed URL instead.`
    );
  }
  const bytes = await streamToBuffer(data.Body as Readable);
  return { ...data, ...encodeObjectBody(bytes, data.ContentType) };
}

export async function uploadObject(client: S3Client, options: QueryOptions): Promise<object> {
  const encoding = (options.encoding || 'utf8') as BufferEncoding;

  const uploadData = (data: any, contentType: string) => {
    if (!data) {
      return '';
    }
    return typeof data === 'object' && contentType.includes('application/json') ? JSON.stringify(data) : data;
  };

  const body = Buffer.from(uploadData(options.data, options.contentType), encoding);

  const params: PutObjectCommandInput = {
    Bucket: options.bucket,
    Key: options.key,
    Body: body,
    ContentType: options.contentType,
    ContentEncoding: encoding,
  };

  const command = new PutObjectCommand(params);
  return await client.send(command);
}

export async function signedUrlForPut(client: S3Client, options: QueryOptions): Promise<object> {
  const params: PutObjectCommandInput = {
    Bucket: options.bucket,
    Key: options.key,
    ContentType: options.contentType,
  };

  const command = new PutObjectCommand(params);
  const url = await getSignedUrl(client as unknown as Parameters<typeof getSignedUrl>[0], command, {
    expiresIn: options.expiresIn || 3600,
  });
  return { url };
}

export async function removeObject(client: S3Client, options: QueryOptions): Promise<object> {
  const params: DeleteObjectCommandInput = {
    Bucket: options.bucket,
    Key: options.key,
  };

  const command = new DeleteObjectCommand(params);
  return await client.send(command);
}
