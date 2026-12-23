import { FileValidator } from '@nestjs/common';
import { detectAvatarImageType } from '@modules/files/avatar-image-type';

export class ImageMagicBytesValidator extends FileValidator {
  constructor() {
    super({});
  }

  // ponytail: any avoids IFile union incompatibility — we only need .buffer
  isValid(file: any): boolean {
    return !!detectAvatarImageType(file?.buffer);
  }

  buildErrorMessage(): string {
    return 'Only JPEG, PNG, GIF, and WebP images are allowed';
  }
}
