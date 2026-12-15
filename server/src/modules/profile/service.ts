import { invalidateUserCredentials } from '@modules/mcp-oauth/revocation';
import { Injectable } from '@nestjs/common';
import { UserRepository } from '@modules/users/repositories/repository';
import { ProfilePreferencesDto, ProfileUpdateDto } from '@modules/profile/dto';
import { dbTransactionWrap } from '@helpers/database.helper';
import { EntityManager, Not } from 'typeorm';
import { UserSessions } from '@entities/user_sessions.entity';
import { ProfileUtilService } from '@modules/profile/util.service';
import { User } from '@entities/user.entity';
import { IProfileService } from '@modules/profile/interfaces/IService';
import { File } from '@entities/file.entity';
import { RequestContext } from '@modules/request-context/service';
import { AUDIT_LOGS_REQUEST_CONTEXT_KEY } from '@modules/app/constants';
import { validatePasswordServer } from 'src/helpers/utils.helper';
import { normalizeAvatar } from './avatar-normalizer';

@Injectable()
export class ProfileService implements IProfileService {
  constructor(
    protected userRepository: UserRepository,
    protected serviceUtils: ProfileUtilService
  ) {}

  getSessionUserDetails(user: User): Partial<User> {
    const { firstName, lastName, avatarId, email, id, mfaEnabled, aiBuildNotificationsEnabled } = user;
    return {
      firstName,
      lastName,
      avatarId,
      email,
      id,
      mfaEnabled,
      aiBuildNotificationsEnabled,
    };
  }

  async addAvatar(userId: string, imageBuffer: Buffer, filename: string): Promise<File> {
    const image = await normalizeAvatar(imageBuffer, filename);
    return dbTransactionWrap(async (manager: EntityManager) => {
      const user = await this.userRepository.getUser({ id: userId }, undefined, undefined, {
        id: true,
        defaultOrganizationId: true,
        email: true,
        avatarId: true,
      });
      const avatar = await this.serviceUtils.addAvatar(userId, image.data, image.filename, manager);
      const auditLogData = {
        userId: user.id,
        organizationId: user.defaultOrganizationId,
        resourceId: user.id,
        resourceName: user.email,
        resourceData: {
          previous_user_details: {
            avatar_id: user.avatarId,
          },
          updated_user_details: {
            avatar_id: avatar.id,
          },
        },
      };
      RequestContext.setLocals(AUDIT_LOGS_REQUEST_CONTEXT_KEY, auditLogData);
      return avatar;
    });
  }

  async updateUserPassword(userId: string, password: string, currentSessionId?: string): Promise<void> {
    validatePasswordServer(password);
    return dbTransactionWrap(async (manager: EntityManager) => {
      const user = await manager.findOneOrFail(User, {
        where: { id: userId },
        select: { id: true, defaultOrganizationId: true, email: true },
      });
      const rawExpiryDays = parseInt(process.env.PASSWORD_EXPIRY_DAYS || '0', 10);
      const passwordExpiry =
        !isNaN(rawExpiryDays) && rawExpiryDays > 0 ? new Date(Date.now() + rawExpiryDays * 24 * 60 * 60 * 1000) : null;
      await this.userRepository.updateOne(
        userId,
        {
          password,
          passwordRetryCount: 0,
          passwordExpiry,
        },
        manager
      );
      await invalidateUserCredentials(manager, userId);
      // Sign the user out everywhere else, keeping the session that made this change
      await manager.delete(UserSessions, {
        userId,
        ...(currentSessionId ? { id: Not(currentSessionId) } : {}),
      });
      const auditLogEntry = {
        userId: user.id,
        organizationId: user.defaultOrganizationId,
        resourceId: user.id,
        resourceName: user.email,
      };
      RequestContext.setLocals(AUDIT_LOGS_REQUEST_CONTEXT_KEY, auditLogEntry);
    });
  }

  async updateUserName(userId: string, updateUserDto: ProfileUpdateDto): Promise<void> {
    return dbTransactionWrap(async (manager: EntityManager) => {
      const user = await manager.findOneOrFail(User, {
        where: { id: userId },
        select: { id: true, defaultOrganizationId: true, email: true, firstName: true, lastName: true },
      });
      const { first_name: firstName, last_name: lastName } = updateUserDto;
      await this.userRepository.updateOne(userId, { firstName, lastName }, manager);
      const auditLogData = {
        userId: user.id,
        organizationId: user.defaultOrganizationId,
        resourceId: user.id,
        resourceName: user.email,
        resourceData: {
          previous_user_details: {
            first_name: user.firstName,
            last_name: user.lastName,
          },
          updated_user_details: {
            first_name: firstName,
            last_name: lastName,
          },
        },
      };
      RequestContext.setLocals(AUDIT_LOGS_REQUEST_CONTEXT_KEY, auditLogData);
    });
  }

  async updatePreferences(userId: string, preferencesDto: ProfilePreferencesDto): Promise<void> {
    return dbTransactionWrap(async (manager: EntityManager) => {
      const user = await manager.findOneOrFail(User, {
        where: { id: userId },
        select: { id: true, defaultOrganizationId: true, email: true, aiBuildNotificationsEnabled: true },
      });
      const { ai_build_notifications_enabled: aiBuildNotificationsEnabled } = preferencesDto;
      await this.userRepository.updateOne(userId, { aiBuildNotificationsEnabled }, manager);
      const auditLogData = {
        userId: user.id,
        organizationId: user.defaultOrganizationId,
        resourceId: user.id,
        resourceName: user.email,
        resourceData: {
          previous_user_details: {
            ai_build_notifications_enabled: user.aiBuildNotificationsEnabled,
          },
          updated_user_details: {
            ai_build_notifications_enabled: aiBuildNotificationsEnabled,
          },
        },
      };
      RequestContext.setLocals(AUDIT_LOGS_REQUEST_CONTEXT_KEY, auditLogData);
    });
  }
}
