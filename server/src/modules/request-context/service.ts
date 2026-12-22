import { AsyncLocalStorage } from 'async_hooks';
import { Request, Response } from 'express';

/** Scope value for code that works on the workspace default branch, whatever the request's branch is. */
export const DEFAULT_BRANCH = Symbol('tjdbDefaultBranch');

export type TjdbBranch = string | typeof DEFAULT_BRANCH;

export class RequestContext {
  static cls = new AsyncLocalStorage<RequestContext>();

  // Separate from `cls`: workers have no req/res, and a stand-in context would switch on per-request memos.
  static tjdbCls = new AsyncLocalStorage<TjdbBranch>();

  /**
   * The branch ToolJet Database reads and writes inside `fn`. Set only where work enters (route, query run, job).
   * The innermost scope wins.
   */
  static runWithTjdbBranch<T>(branch: TjdbBranch, fn: () => T): T {
    return this.tjdbCls.run(branch, fn);
  }

  static get tjdbBranch(): TjdbBranch | undefined {
    return this.tjdbCls.getStore();
  }

  static get currentContext() {
    return this.cls.getStore();
  }

  static setLocals(key: string, data: any) {
    const context = this.currentContext;
    if (!context) {
      console.error('RequestContext is not set');
      return;
    }
    if (!context.res.locals) {
      context.res.locals = {};
    }
    context.res.locals[key] = data;
  }

  static getTransactionId(): string | undefined {
    const context = this.currentContext;
    return context?.res?.locals?.tj_transactionId || '';
  }

  static getRoute(): string | undefined {
    const context = this.currentContext;
    return context?.res?.locals?.tj_route || 'unknown';
  }

  static getStartTime(): number | undefined {
    const context = this.currentContext;
    return context?.res?.locals?.tj_start_time;
  }

  constructor(
    public readonly req: Request,
    public readonly res: Response
  ) {}
}
