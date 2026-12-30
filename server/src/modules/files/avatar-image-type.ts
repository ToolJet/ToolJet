const avatarImageSignatures = [
  { format: 'jpeg', extension: 'jpg', mime: 'image/jpeg', signature: Buffer.from([0xff, 0xd8, 0xff]) },
  {
    format: 'png',
    extension: 'png',
    mime: 'image/png',
    signature: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  },
  { format: 'gif', extension: 'gif', mime: 'image/gif', signature: Buffer.from('GIF87a') },
  { format: 'gif', extension: 'gif', mime: 'image/gif', signature: Buffer.from('GIF89a') },
] as const;

const riff = Buffer.from('RIFF');
const webp = Buffer.from('WEBP');

export function detectAvatarImageType(data?: Buffer) {
  if (!data || data.length < 12) return undefined;

  if (data.subarray(0, 4).equals(riff) && data.subarray(8, 12).equals(webp)) {
    return { format: 'webp', extension: 'webp', mime: 'image/webp' } as const;
  }

  return avatarImageSignatures.find(({ signature }) => data.subarray(0, signature.length).equals(signature));
}
