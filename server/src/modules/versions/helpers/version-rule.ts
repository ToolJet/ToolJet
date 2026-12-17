import { HttpException } from '@nestjs/common';

// Version lifecycle rules a dashboard error can break. The throw site names the rule; External API v2
// maps rules to its status and code (helpers/v2-errors.ts), so rewording a message changes neither.
export enum VERSION_RULE {
  MULTI_ENVIRONMENT_NOT_LICENSED = 'MULTI_ENVIRONMENT_NOT_LICENSED',
  ONLY_ONE_DRAFT = 'ONLY_ONE_DRAFT',
  RELEASED_VERSION = 'RELEASED_VERSION',
  LAST_VERSION = 'LAST_VERSION',
  GIT_DELETE_BLOCKED = 'GIT_DELETE_BLOCKED',
  MODULE_VERSION_IN_USE = 'MODULE_VERSION_IN_USE',
  SLUG_CONFLICT = 'SLUG_CONFLICT',
  DEV_BUILD_PINNED = 'DEV_BUILD_PINNED',
  CANNOT_PROMOTE_DRAFT = 'CANNOT_PROMOTE_DRAFT',
  NOT_IN_PRODUCTION = 'NOT_IN_PRODUCTION',
  DRAFT_MODULE_DEPENDENCY = 'DRAFT_MODULE_DEPENDENCY',
  MODULE_NOT_RELEASED = 'MODULE_NOT_RELEASED',
  DEPENDENCY_BLOCKED = 'DEPENDENCY_BLOCKED',
  INVALID_PROMOTION_TARGET = 'INVALID_PROMOTION_TARGET',
  VERSION_IMMUTABLE = 'VERSION_IMMUTABLE',
}

const RULE = Symbol('versionRule');

// Tags the exception without touching its message or response body, so the dashboard sees no difference.
export const withVersionRule = <E extends HttpException>(error: E, rule: VERSION_RULE): E =>
  Object.defineProperty(error, RULE, { value: rule });

export const versionRuleOf = (error: unknown): VERSION_RULE | undefined =>
  (error as { [RULE]?: VERSION_RULE } | null)?.[RULE];
