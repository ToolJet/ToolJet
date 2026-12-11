import {
  Body,
  ClassSerializerInterceptor,
  Controller,
  Patch,
  UseGuards,
  UseInterceptors,
  UploadedFile,
  ParseFilePipe,
  MaxFileSizeValidator,
  Get,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { plainToInstance } from 'class-transformer';
import { JwtAuthGuard } from '@modules/session/guards/jwt-auth.guard';
import { User, UserEntity } from '@modules/app/decorators/user.decorator';
import { ChangePasswordDto } from '@modules/users/dto';
import { ProfileService } from '@modules/profile/service';
import { ProfileAvatarResponseDto, ProfilePreferencesDto, ProfileUpdateDto } from './dto';
import { IProfileController } from './interfaces/IController';
import { FEATURE_KEY, MAX_AVATAR_FILE_SIZE } from './constants';
import { ImageMagicBytesValidator } from './image-magic-bytes.validator';
import { AvatarUploadError } from './avatar-upload-error';
import { PasswordRevalidateGuard } from './guards/password-revalidate.guard';
import { InitModule } from '@modules/app/decorators/init-module';
import { MODULES } from '@modules/app/constants/modules';
import { FeatureAbilityGuard } from './ability/guard';
import { InitFeature } from '@modules/app/decorators/init-feature.decorator';

@Controller('profile')
@InitModule(MODULES.PROFILE)
@UseGuards(JwtAuthGuard, FeatureAbilityGuard)
export class ProfileController implements IProfileController {
  constructor(protected profileService: ProfileService) {}

  @InitFeature(FEATURE_KEY.GET)
  @Get()
  async getUserDetails(@User() user: UserEntity) {
    return this.profileService.getSessionUserDetails(user);
  }

  @InitFeature(FEATURE_KEY.UPDATE)
  @Patch()
  async update(@User() user: UserEntity, @Body() updateUserDto: ProfileUpdateDto) {
    await this.profileService.updateUserName(user.id, updateUserDto);
    await user.reload();
    return {
      first_name: user.firstName,
      last_name: user.lastName,
    };
  }

  // Separate from @Patch() above because ProfileUpdateDto requires first_name — a
  // preference toggle has no business sending the user's name along with it.
  @InitFeature(FEATURE_KEY.UPDATE_PREFERENCES)
  @Patch('preferences')
  async updatePreferences(@User() user: UserEntity, @Body() preferencesDto: ProfilePreferencesDto) {
    await this.profileService.updatePreferences(user.id, preferencesDto);
    return { ai_build_notifications_enabled: preferencesDto.ai_build_notifications_enabled };
  }

  @InitFeature(FEATURE_KEY.UPDATE_AVATAR)
  @Patch('avatar')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_AVATAR_FILE_SIZE } }), ClassSerializerInterceptor)
  async addAvatar(
    @User() user: UserEntity,
    @UploadedFile(
      new ParseFilePipe({
        validators: [new MaxFileSizeValidator({ maxSize: MAX_AVATAR_FILE_SIZE }), new ImageMagicBytesValidator()],
        exceptionFactory: () => new AvatarUploadError('AVATAR_INVALID_IMAGE'),
      })
    )
    file: { buffer: Buffer; originalname: string }
  ): Promise<ProfileAvatarResponseDto> {
    const { id, filename } = await this.profileService.addAvatar(user.id, file.buffer, file.originalname);
    return plainToInstance(ProfileAvatarResponseDto, { id, filename });
  }

  @InitFeature(FEATURE_KEY.UPDATE_PASSWORD)
  @UseGuards(PasswordRevalidateGuard)
  @Patch('password')
  async changePassword(@User() user: UserEntity, @Body() changePasswordDto: ChangePasswordDto) {
    await this.profileService.updateUserPassword(user.id, changePasswordDto.newPassword, user.sessionId);
    return;
  }
}
