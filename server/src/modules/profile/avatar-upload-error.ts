import { HttpException, HttpStatus } from '@nestjs/common';

const avatarErrors = {
  AVATAR_INVALID_IMAGE: [HttpStatus.BAD_REQUEST, 'Upload a valid JPEG, PNG, GIF, or WebP image'],
  AVATAR_FORMAT_MISMATCH: [HttpStatus.BAD_REQUEST, 'The filename extension must match the image format'],
  AVATAR_IMAGE_LIMITS: [HttpStatus.BAD_REQUEST, 'Use a smaller image or a shorter animation'],
  AVATAR_PROCESSING_UNAVAILABLE: [
    HttpStatus.SERVICE_UNAVAILABLE,
    'Avatar processing is temporarily unavailable. Try again.',
  ],
} as const;

export type AvatarUploadErrorCode = keyof typeof avatarErrors;

export class AvatarUploadError extends HttpException {
  constructor(readonly code: AvatarUploadErrorCode) {
    const [status, message] = avatarErrors[code];
    super(message, status);
  }
}
