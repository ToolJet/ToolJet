import { User } from '@entities/user.entity';
import { AppCreateDto } from '@modules/apps/dto';
import { App } from '@entities/app.entity';
import { ListModuleDependentsQueryDto, ListModuleDependentsResponseDto } from './dto/dependents.dto';

export interface IModulesController {
  create(user: User, appCreateDto: AppCreateDto): Promise<any>;
  dependents(user: User, app: App, query: ListModuleDependentsQueryDto): Promise<ListModuleDependentsResponseDto>;
}
