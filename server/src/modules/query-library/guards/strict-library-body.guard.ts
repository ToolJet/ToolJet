import { BadRequestException, CanActivate, ExecutionContext, Injectable, mixin, Type } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';

// Reads a library route's body against its DTO before the global pipe does: that pipe strips unknown fields (so they
// must be refused here), and it turns a body that isn't a plain JSON object (text/plain, a `constructor` key, a
// 2000-deep nest) into a 500. Here each of those is a 400.
export function assertStrictLibraryBody<T extends object>(dtoType: new () => T, body: unknown): T {
  if (!body || typeof body !== 'object' || Array.isArray(body))
    throw new BadRequestException('The request body must be a JSON object');
  let dto: T;
  let errors: ReturnType<typeof validateSync>;
  try {
    dto = plainToInstance(dtoType, body);
    errors = validateSync(dto, { whitelist: true, forbidNonWhitelisted: true });
  } catch {
    throw new BadRequestException('The request body could not be read');
  }
  if (errors.length) throw new BadRequestException(errors.flatMap((error) => Object.values(error.constraints ?? {})));
  return dto;
}

export const StrictLibraryBody = (dtoType: new () => object): Type<CanActivate> => {
  @Injectable()
  class StrictLibraryBodyGuard implements CanActivate {
    canActivate(context: ExecutionContext): boolean {
      assertStrictLibraryBody(dtoType, context.switchToHttp().getRequest().body);
      return true;
    }
  }
  return mixin(StrictLibraryBodyGuard);
};
