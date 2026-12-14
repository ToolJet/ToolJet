import { Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { plainToInstance } from 'class-transformer';
import { AllUserResponse, UpdateUserTypeDto } from '@modules/onboarding/dto/user.dto';
import { IUsersService } from '@modules/users/interfaces/IService';
import { User } from '@entities/user.entity';
import { UserRepository } from './repositories/repository';
import { OrganizationUsersRepository } from '@modules/organization-users/repository';
import {
  ListUsersV2QueryDto,
  ListUsersV2ResponseDto,
  ListUserWorkspacesV2QueryDto,
  ListUserWorkspacesV2ResponseDto,
  UserV2ResponseDto,
  toUserV2Response,
  toUserWorkspaceV2Response,
} from './dto/v2';

@Injectable()
export class UsersService implements IUsersService {
  constructor(
    protected usersRepository: UserRepository,
    protected organizationUsersRepository: OrganizationUsersRepository
  ) {}

  findInstanceUsers(
    options: any
  ): Promise<{ meta: { total_pages: number; total_count: number; current_page: number }; users: AllUserResponse[] }> {
    throw new Error('Method not implemented.');
  }
  updateUserType(updateUserTypeDto: UpdateUserTypeDto, user: User): Promise<void> {
    throw new Error('Method not implemented.');
  }
  updatePassword(userId: string, user: User | undefined, password: string, manager?: EntityManager): Promise<void> {
    throw new Error('Method not implemented.');
  }
  autoUpdateUserPassword(userId: string, user: User): Promise<string> {
    throw new Error('Method not implemented.');
  }

  async listUsersV2(query: ListUsersV2QueryDto): Promise<ListUsersV2ResponseDto> {
    const page = query.page ?? 1;
    const perPage = query.per_page ?? 20;
    const { users, totalCount } = await this.usersRepository.queryInstanceUsers({
      search: query.search,
      status: query.status,
      page,
      perPage,
    });
    return plainToInstance(ListUsersV2ResponseDto, {
      data: users.map(toUserV2Response),
      pagination: { page, per_page: perPage, total_count: totalCount },
    });
  }

  getUserV2(user: User): UserV2ResponseDto {
    return toUserV2Response(user);
  }

  async listUserWorkspacesV2(
    user: User,
    query: ListUserWorkspacesV2QueryDto
  ): Promise<ListUserWorkspacesV2ResponseDto> {
    const page = query.page ?? 1;
    const perPage = query.per_page ?? 20;
    const { organizationUsers, totalCount } = await this.organizationUsersRepository.queryUserWorkspaces(user.id, {
      page,
      perPage,
    });
    return plainToInstance(ListUserWorkspacesV2ResponseDto, {
      data: organizationUsers.map(toUserWorkspaceV2Response),
      pagination: { page, per_page: perPage, total_count: totalCount },
    });
  }
}
