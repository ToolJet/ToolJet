import { AsyncLocalStorage } from 'async_hooks';
import { Request, Response } from 'express';

export class RequestContext {
  static cls = new AsyncLocalStorage<RequestContext>();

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

  /** Appends to a locals array; returns false outside a request so the caller can fall back. */
  static appendLocals(key: string, data: unknown): boolean {
    const context = this.currentContext;
    if (!context) return false;
    if (!context.res.locals) {
      context.res.locals = {};
    }
    context.res.locals[key] = [...(context.res.locals[key] ?? []), data];
    return true;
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
