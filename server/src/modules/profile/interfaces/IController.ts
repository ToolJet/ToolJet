import { UpdateUserDto } from '@modules/onboarding/dto/user.dto';
import { User } from '@entities/user.entity';
import { ChangePasswordDto } from '@modules/users/dto';
import { ProfileAvatarResponseDto, ProfilePreferencesDto } from '@modules/profile/dto';

export interface IProfileController {
  getUserDetails(user: User): Promise<Partial<User>>;

  update(
    user: any,
    updateUserDto: UpdateUserDto
  ): Promise<{
    first_name: string;
    last_name: string;
  }>;

  updatePreferences(
    user: any,
    preferencesDto: ProfilePreferencesDto
  ): Promise<{
    ai_build_notifications_enabled: boolean;
  }>;

  addAvatar(user: User, file: { buffer: Buffer; originalname: string }): Promise<ProfileAvatarResponseDto>;

  changePassword(user: any, changePasswordDto: ChangePasswordDto): Promise<void>;
}
