import * as stream from 'stream';
import { encodeObjectBody, isTextContentType, MAX_BINARY_OBJECT_BYTES } from '@tooljet-plugins/common';
export async function listBuckets(client, _options) {
  const [buckets, ,] = await client.getBuckets({
    autoPaginate: false,
  });
  return { buckets: buckets.map((bucket) => bucket.name) };
}
export async function listFiles(client, options) {
  const [, , metadata] = await client
    .bucket(options['bucket'])
    .getFiles({ prefix: options['prefix'], autoPaginate: false });
  return { files: metadata.items };
}
export async function getFile(client, options) {
  const file = client.bucket(options['bucket']).file(options['file']);
  // The read stream does not carry the content type; the metadata does.
  const [metadata] = await file.getMetadata();
  const size = Number(metadata?.size ?? 0);
  if (size > MAX_BINARY_OBJECT_BYTES && !isTextContentType(metadata?.contentType)) {
    throw new Error(
      `Object is ${Math.round(
        size / 1024 / 1024
      )} MB; binary objects over 25 MB cannot be read through this query. Use a signed URL instead.`
    );
  }
  const stream = file.createReadStream();
  const bytes = await new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    stream.on('data', (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
    stream.on('error', reject);
    stream.on('end', () => resolve(Buffer.concat(chunks)));
  });
  return { ContentType: metadata?.contentType, ...encodeObjectBody(bytes, metadata?.contentType) };
}
export async function uploadFile(client, options) {
  // Get a reference to the bucket
  const myBucket = client.bucket(options['bucket']);
  // Create a reference to a file object
  const file = myBucket.file(options['file']);
  // Create a pass through stream from a string
  const passthroughStream = new stream.PassThrough();
  passthroughStream.end(Buffer.from(options['data'], options['encoding'] || 'utf8'));
  passthroughStream.pipe(
    file.createWriteStream({
      metadata: { contentType: options['contentType'] },
    })
  );
  return { success: true };
}
export async function signedUrlForGet(client, options) {
  const defaultExpiry = Date.now() + 15 * 60 * 1000; // 15 mins
  const expiresIn = options['expiresIn'] ? Date.now() + options['expiresIn'] * 1000 : defaultExpiry;
  const [url] = await client.bucket(options['bucket']).file(options['file']).getSignedUrl({
    version: 'v4',
    action: 'read',
    expires: expiresIn,
  });
  return { url };
}
export async function signedUrlForPut(client, options) {
  const defaultExpiry = Date.now() + 15 * 60 * 1000; // 15 mins
  const expiresIn = options['expiresIn'] ? Date.now() + options['expiresIn'] * 1000 : defaultExpiry;
  const [url] = await client
    .bucket(options['bucket'])
    .file(options['file'])
    .getSignedUrl(
      Object.assign(
        { version: 'v4', action: 'write', expires: expiresIn },
        options['contentType'] && { contentType: options['contentType'] }
      )
    );
  return { url };
}
