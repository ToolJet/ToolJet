import { CallHandler, ExecutionContext, HttpException, HttpStatus, Injectable, NestInterceptor } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { from, Observable } from 'rxjs';
import { switchMap } from 'rxjs/operators';
import { MODULES } from '@modules/app/constants/modules';
import { User } from '@entities/user.entity';
import { PersonalAccessTokenScope } from '@modules/external-apis/constants';
import { actionName, CONFIRMATION_HEADER, GRANT_HEADER, isConfirmedAction, WANT_GRANT_HEADER } from './constants';
import { actionDetails, requestHash } from './request-binding';
import { ActionConfirmationsService } from './service';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The 428 body the frontend reads to open the confirm window (AllExceptionsFilter passes reason and id through). */
export type ConfirmationRequiredBody = {
  statusCode: 428;
  reason: typeof CONFIRMATION_REQUIRED;
  message: string;
  confirmationId: string;
};

export const CONFIRMATION_REQUIRED = 'action_confirmation_required';

/**
 * Who is asked. A browser login signed in with a password is, because app code (RunJS, `{{ }}`) runs inside it and
 * could act as the user. An embedded app's session is too: app code runs there as well. Not asked: sessions signed in
 * with SSO (they have no password to give yet), and tokens (CLI, API, MCP), where no app code runs and making one
 * needs this confirmation.
 */
export function needsConfirmation(user: (User & { oauthGrantId?: string }) | undefined): boolean {
  if (!user?.id || !user.sessionId) return false;
  if (user.oauthGrantId) return false;
  // For now, only sessions signed in with a password: an SSO user doesn't know the password ToolJet keeps for them
  // (a random one), so they couldn't confirm. Fresh SSO sign-in in the confirm window is still to come.
  if (!user.isPATLogin) return user.isPasswordLogin === true;
  return user.patScope === PersonalAccessTokenScope.APP || (!user.patScope && !!user.patAppId);
}

/**
 * Holds back the actions in CONFIRMED_ACTIONS until the user confirms them with the password in ToolJet's confirm
 * window. The first request gets 428 and a confirmation id. Once the user approves it, the same request sent again
 * with the id in the `tj-action-confirmation` header goes through, once. That request may ask for a grant
 * (`tj-action-confirmation-want-grant`): a secret, returned in the `tj-action-confirmation-grant` response header,
 * that lets later held-back actions of the same session and workspace through while they keep coming (GRANT_TTL_MINUTES
 * apart, GRANT_MAX_MINUTES at most).
 *
 * An interceptor, like PatScopeInterceptor: global interceptors run after the route guards, so the user is known.
 */
@Injectable()
export class ActionConfirmationInterceptor implements NestInterceptor {
  constructor(
    private readonly reflector: Reflector,
    private readonly confirmations: ActionConfirmationsService
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
    if (context.getType() !== 'http') return next.handle();
    const request = context.switchToHttp().getRequest();
    const user = (request.oauthDelegatedUser ?? request.user) as User | undefined;
    if (!needsConfirmation(user)) return next.handle();

    const module = this.reflector.get<MODULES>('tjModuleId', context.getClass());
    const feature = this.reflector.get<string>('tjFeatureId', context.getHandler());
    if (!isConfirmedAction(module, feature, { method: request.method, query: request.query })) return next.handle();

    const response = context.switchToHttp().getResponse();
    return from(this.check(request, response, user, module, feature)).pipe(switchMap(() => next.handle()));
  }

  private async check(
    request: any,
    response: any,
    user: User,
    module: MODULES,
    feature: string | undefined
  ): Promise<void> {
    const workspaceId = user.organizationId;
    const grant = firstHeader(request, GRANT_HEADER);
    if (
      grant &&
      (await this.confirmations.useGrant({
        secret: grant,
        userId: user.id,
        sessionId: user.sessionId,
        organizationId: workspaceId,
      }))
    ) {
      return;
    }

    const hash = requestHash({ method: request.method, url: request.originalUrl, workspaceId, body: request.body });
    const confirmationId = firstHeader(request, CONFIRMATION_HEADER);
    if (
      typeof confirmationId === 'string' &&
      UUID.test(confirmationId) &&
      (await this.confirmations.consume({
        id: confirmationId,
        userId: user.id,
        sessionId: user.sessionId,
        requestHash: hash,
      }))
    ) {
      if (firstHeader(request, WANT_GRANT_HEADER) === '1') {
        const secret = await this.confirmations.openGrant(confirmationId);
        if (secret) response.setHeader(GRANT_HEADER, secret);
      }
      return;
    }

    const id = await this.confirmations.create({
      userId: user.id,
      sessionId: user.sessionId,
      organizationId: workspaceId,
      requestHash: hash,
      summary: {
        action: actionName(module, feature),
        method: request.method,
        path: String(request.originalUrl ?? '').split('?')[0],
        details: actionDetails(request.params, request.body),
      },
    });
    const body: ConfirmationRequiredBody = {
      statusCode: HttpStatus.PRECONDITION_REQUIRED,
      reason: CONFIRMATION_REQUIRED,
      message: 'Confirm this action with your password.',
      confirmationId: id,
    };
    throw new HttpException(body, HttpStatus.PRECONDITION_REQUIRED);
  }
}

function firstHeader(request: any, name: string): string | undefined {
  const value = request.headers?.[name];
  const first = Array.isArray(value) ? value[0] : value;
  return typeof first === 'string' && first ? first : undefined;
}
