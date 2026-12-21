import { ExecutionContext } from '@nestjs/common';
import {
  ActiveAuditRouteSpec,
  AuditableRequest,
  AuditEventRecord,
  AuditTargetRef,
  FieldSpec,
  Snapshot,
} from '../types';
import { AuditAction, AuditTargetType } from '../catalog';

export interface LoadedSubject {
  id: string;
  snapshot: Snapshot;
  // The workspace the resource lives in; the event's workspace_id for anything that isn't a workspace.
  workspaceId?: string | null;
  parent?: AuditTargetRef['parent'];
}

/** Work captured before the handler, finished after it. */
export interface PendingAudit {
  spec: ActiveAuditRouteSpec;
  before: LoadedSubject | null;
  // Bulk routes: the before state of each item, by resolved id.
  beforeItems?: Map<string, LoadedSubject>;
}

/** Community edition binds a no-op; Enterprise binds the real engine. */
export abstract class IAuditEngine {
  abstract readonly isNoop: boolean;
  /** Synchronous check so routes without a spec skip all audit work. */
  abstract hasSpec(context: ExecutionContext): boolean;
  /** Before the handler: resolve the target and snapshot it. */
  abstract before(context: ExecutionContext): Promise<PendingAudit | null>;
  /** After the handler resolved (the change is committed): diff and persist. */
  abstract after(pending: PendingAudit, context: ExecutionContext, result: unknown): Promise<void>;
  /** Called by the permission guard when it rejects a request. */
  abstract denied(context: ExecutionContext): Promise<void>;
  /** Runs audit work that follows the handler, in the request and before the response. */
  abstract schedule(work: () => Promise<void>): Promise<void>;
}

/** Knows how to load and describe one kind of audited resource. */
export interface IAuditSubjectAdapter {
  readonly targetType: AuditTargetType;
  // Registry key when several adapters share a target type; a spec picks it with `subject`.
  readonly key?: string;
  readonly fields: FieldSpec;
  /** Fields for one event, when they depend on the resource (e.g. one per environment). Defaults to `fields`. */
  fieldsFor?(before: Snapshot | null, after: Snapshot | null): FieldSpec;
  loadBefore(identifier: string, request: AuditableRequest): Promise<LoadedSubject | null>;
  fromResponse(body: unknown, request?: AuditableRequest): LoadedSubject | null;
  /** Current state by resolved id, for specs with `after: 'reload'`. */
  loadCurrent(id: string, request?: AuditableRequest): Promise<LoadedSubject | null>;
  displayName(snapshot: Snapshot): string;
  /** Target of a denied request, from what the request names (no DB read). */
  describeRequest(
    request: AuditableRequest
  ): { id: string | null; displayName: string } & Pick<LoadedSubject, 'workspaceId' | 'parent'>;
  /** Extra context for one event, e.g. the release a version replaced. */
  metadata?(
    action: AuditAction,
    before: LoadedSubject | null,
    after: LoadedSubject | null,
    request: AuditableRequest
  ): Record<string, unknown> | null;
}

export const AUDIT_SUBJECT_ADAPTERS = Symbol('AUDIT_SUBJECT_ADAPTERS');

export abstract class IAuditSink {
  abstract write(events: AuditEventRecord[]): Promise<void>;
}
