import {
  applyDecorators,
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
  UseInterceptors,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { RequestContext } from '@modules/request-context/service';

@Injectable()
export class AttendedInterceptor implements NestInterceptor {
  intercept(_context: ExecutionContext, next: CallHandler): Observable<unknown> {
    // Called inside the scope: Nest binds the async context at that call, not at subscribe.
    return RequestContext.runAttended(() => next.handle());
  }
}

/** For a route where a person brings in tables, so their raw SQL may run. Opening an app is not one. */
export function Attended(): MethodDecorator {
  return applyDecorators(UseInterceptors(AttendedInterceptor));
}
