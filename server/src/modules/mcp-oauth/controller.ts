import {
  ArgumentsHost,
  Body,
  Catch,
  Controller,
  ExceptionFilter,
  Get,
  HttpException,
  Options,
  Param,
  Post,
  Query,
  Req,
  Res,
  UseFilters,
  SetMetadata,
  UseGuards,
  UnauthorizedException,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { McpOAuthThrottleGuard } from './throttle.guard';
import { McpOAuthAccountGuard } from './account.guard';
import { JwtAuthGuard } from '@modules/session/guards/jwt-auth.guard';
import { McpOAuthService } from './service';
import { continueToInstance, instanceChooser } from './instance-chooser';
import { equalSecret, stringParam, OAuthFailure, OAuthRedirectFailure } from './protocol';
import { User } from '@entities/user.entity';
import { BootstrapInput, ConsentInput, ViewerInput, WorkspaceInput } from './dto';

@Catch()
export class McpOAuthExceptionFilter implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    const status =
      error instanceof OAuthFailure ? error.status : error instanceof HttpException ? error.getStatus() : 500;
    res.setHeader('Cache-Control', 'no-store');
    if (error instanceof OAuthRedirectFailure) {
      res.redirect(302, error.redirectUrl);
      return;
    }
    const req = host.switchToHttp().getRequest<Request>();
    if (
      error instanceof OAuthFailure &&
      error.error === 'invalid_client' &&
      req.headers.authorization &&
      !/\/exchange\/?$/i.test(req.path)
    ) {
      res.setHeader('WWW-Authenticate', 'Basic realm="ToolJet MCP OAuth"');
    }
    res.status(status).json({
      error:
        error instanceof OAuthFailure
          ? error.error
          : status === 401
            ? 'invalid_token'
            : status === 404
              ? 'not_found'
              : 'server_error',
      error_description:
        error instanceof OAuthFailure ? error.message : status === 500 ? 'OAuth request failed' : 'Request denied',
    });
  }
}

@Controller('mcp-oauth')
@UseFilters(McpOAuthExceptionFilter)
@UseGuards(McpOAuthThrottleGuard)
export class McpOAuthController {
  constructor(private readonly oauth: McpOAuthService) {}

  private headers(res: Response) {
    res.set({ 'Cache-Control': 'no-store', Pragma: 'no-cache', 'Referrer-Policy': 'no-referrer' });
  }
  private bindBrowser(res: Response, flow: { id: string; csrf: string }) {
    res.cookie(this.oauth.cookieName(flow.id), flow.csrf, {
      httpOnly: true,
      secure: this.oauth.settings().issuer.startsWith('https:'),
      sameSite: 'lax',
      path: new URL(this.oauth.settings().issuer).pathname,
      maxAge: 600000,
    });
  }
  private csrf(req: Request, id: string) {
    const cookie = req.cookies?.[this.oauth.cookieName(id)];
    if (
      req.method !== 'GET' &&
      (typeof req.headers.origin !== 'string' || req.headers['x-tooljet-oauth-csrf'] !== cookie)
    ) {
      throw new OAuthFailure('access_denied', 'Invalid browser authorization request', 403);
    }
    return cookie;
  }
  private origin(req: Request): string {
    const origin = req.headers.origin || req.headers['x-tooljet-oauth-origin'];
    return typeof origin === 'string' ? origin : new URL(this.oauth.settings().browser).origin;
  }
  private async browserMutation(req: Request) {
    if (typeof req.headers.origin !== 'string' || req.headers['x-tooljet-oauth'] !== '1') {
      throw new OAuthFailure('access_denied', 'Invalid browser request', 403);
    }
    await this.oauth.assertBrowserOrigin((req.user as User).organizationId, req.headers.origin);
  }
  @Post('interactions/:id/bootstrap')
  async bootstrap(@Param('id') id: string, @Body() body: BootstrapInput, @Req() req: Request, @Res() res: Response) {
    this.headers(res);
    if (typeof req.headers.origin !== 'string') throw new OAuthFailure('access_denied', 'Missing browser origin', 403);
    const csrf = await this.oauth.bootstrapBrowser(id, body.ticket, body.nonce, req.headers.origin);
    res.cookie(this.oauth.cookieName(id), csrf, {
      httpOnly: true,
      secure: req.headers.origin.startsWith('https:'),
      sameSite: 'lax',
      path: new URL(this.oauth.settings().issuer).pathname,
      maxAge: 600000,
    });
    res.status(204).end();
  }
  @Get('authorize')
  async authorize(@Query() query: Record<string, unknown>, @Res() res: Response) {
    this.headers(res);
    const flow = await this.oauth.start(query);
    if (flow.csrf) this.bindBrowser(res, flow);
    res.redirect(flow.location);
  }
  @Get('hosted/choose')
  async choose(@Query('request') raw: string, @Req() req: Request, @Res() res: Response) {
    const id = stringParam(raw, 'request');
    const csrf = req.cookies?.[this.oauth.cookieName(id)];
    const { client } = await this.oauth.hosted.choice(id, csrf);
    this.renderChooser(res, id, csrf, client.name);
  }
  private renderChooser(res: Response, id: string, csrf: string, clientName: string, error = '') {
    this.headers(res);
    // Chromium sends Origin: null on same-origin form POSTs under no-referrer.
    res.set('Referrer-Policy', 'same-origin');
    res.set(
      'Content-Security-Policy',
      "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"
    );
    res.type('html').send(instanceChooser(this.oauth.settings().issuer, id, csrf, clientName, error));
  }
  @Post('hosted/choose')
  async chooseInstance(@Body() body: Record<string, unknown>, @Req() req: Request, @Res() res: Response) {
    this.headers(res);
    const id = stringParam(body.request, 'request');
    const csrf = req.cookies?.[this.oauth.cookieName(id)];
    if (
      !req.is('application/x-www-form-urlencoded') ||
      req.headers.origin !== new URL(this.oauth.settings().issuer).origin ||
      !equalSecret(csrf, stringParam(body.csrf, 'csrf'))
    )
      throw new OAuthFailure('access_denied', 'Invalid browser request', 403);
    const hosted = this.oauth.hosted;
    const { params, client } = await hosted.choice(id, csrf);
    let target: ReturnType<typeof hosted.find>;
    if (body.destination === 'instance') {
      try {
        target = hosted.find(body.url);
      } catch (error) {
        if (!(error instanceof OAuthFailure)) throw error;
        res.status(400);
        return this.renderChooser(res, id, csrf, client.name, error.message);
      }
    } else if (body.destination !== 'cloud') throw new OAuthFailure('invalid_request', 'Choose an instance');
    let flow: Awaited<ReturnType<McpOAuthService['start']>>;
    try {
      flow = target ? await hosted.handoff(params, client, target) : await this.oauth.start(params, false);
    } catch (error) {
      if (!(error instanceof OAuthFailure)) throw error;
      res.status(error.status);
      return this.renderChooser(res, id, csrf, client.name, error.message);
    }
    await hosted.choice(id, csrf, true);
    res.clearCookie(this.oauth.cookieName(id), { path: new URL(this.oauth.settings().issuer).pathname });
    if (flow.csrf) this.bindBrowser(res, flow);
    res.set('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'; base-uri 'none'");
    res.type('html').send(continueToInstance(flow.location));
  }
  @Post('hosted/requests')
  async hostedRequest(@Body() body: Record<string, unknown>, @Req() req: Request, @Res() res: Response) {
    this.headers(res);
    res.status(201).json(await this.oauth.hosted.receive(body, req.headers.authorization));
  }
  @Get('hosted/open')
  async openHosted(@Query('ticket') ticket: string, @Res() res: Response) {
    this.headers(res);
    const flow = await this.oauth.openHosted(ticket);
    this.bindBrowser(res, flow);
    res.redirect(flow.location);
  }
  @Get('interactions/:id')
  async interaction(@Param('id') id: string, @Req() req: Request, @Res() res: Response) {
    this.headers(res);
    res.json(await this.oauth.preview(id, this.csrf(req, id), this.origin(req)));
  }
  @Get('interactions/:id/workspaces')
  @UseGuards(McpOAuthAccountGuard)
  async workspaces(@Param('id') id: string, @Req() req: Request, @Res() res: Response) {
    this.headers(res);
    res.json(await this.oauth.workspaces(id, this.csrf(req, id), req.user as User, this.origin(req)));
  }
  @Post('interactions/:id/workspace')
  async selectWorkspace(
    @Param('id') id: string,
    @Body() body: WorkspaceInput,
    @Req() req: Request,
    @Res() res: Response
  ) {
    this.headers(res);
    this.oauth.assertEnabled();
    if ((body.workspace !== undefined) === (body.workspaceId !== undefined))
      throw new OAuthFailure('invalid_request', 'Choose one workspace reference');
    const idOnly = body.workspaceId !== undefined;
    const flow = await this.oauth.selectWorkspace(
      id,
      this.csrf(req, id),
      idOnly ? body.workspaceId : body.workspace,
      this.origin(req),
      idOnly
    );
    this.bindBrowser(res, flow);
    res.clearCookie(this.oauth.cookieName(id), { path: new URL(this.oauth.settings().issuer).pathname });
    res.json({ redirectUrl: flow.location });
  }
  @Post('interactions/:id/cancel')
  async cancelSelection(@Param('id') id: string, @Req() req: Request, @Res() res: Response) {
    this.headers(res);
    const result = await this.oauth.cancelSelection(id, this.csrf(req, id), this.origin(req));
    res.clearCookie(this.oauth.cookieName(id), { path: new URL(this.oauth.settings().issuer).pathname });
    res.json(result);
  }
  @Get('interactions/:id/session')
  @UseGuards(McpOAuthAccountGuard)
  async session(@Param('id') id: string, @Req() req: Request, @Res() res: Response) {
    this.headers(res);
    const flow = await this.oauth.interaction(id, this.csrf(req, id), undefined, this.origin(req));
    const user = await this.oauth.workspaceUser(req.user as User, flow.payload.organizationId);
    if (flow.payload.approvalAccountId && flow.payload.approvalAccountId !== user.id)
      throw new OAuthFailure('access_denied', 'Sign in with the account that approved this connection', 403);
    await this.oauth.assertCurrentAuthentication(user, flow.payload.organizationId);
    res.json({ email: user.email, accountId: user.id });
  }
  @Post('interactions/:id')
  @UseGuards(McpOAuthAccountGuard)
  async consent(@Param('id') id: string, @Body() body: ConsentInput, @Req() req: Request, @Res() res: Response) {
    this.headers(res);
    if (typeof body.allow !== 'boolean') throw new OAuthFailure('invalid_request', 'Choose Allow or Cancel');
    // A different tab may have signed in as another user since consent was displayed.
    if (body.accountId !== undefined && body.accountId !== (req.user as User).id) throw new UnauthorizedException();
    if (body.resume !== undefined && typeof body.resume !== 'boolean')
      throw new OAuthFailure('invalid_request', 'Invalid continuation');
    if (body.workspaceId !== undefined) {
      if (!body.allow || body.resume || body.accountId !== (req.user as User).id)
        throw new OAuthFailure('invalid_request', 'Approve a workspace for the signed-in account');
      const selected = await this.oauth.selectWorkspace(
        id,
        this.csrf(req, id),
        body.workspaceId,
        this.origin(req),
        true,
        req.user as User
      );
      this.bindBrowser(res, selected);
      res.clearCookie(this.oauth.cookieName(id), { path: new URL(this.oauth.settings().issuer).pathname });
      res.status(200).json({ redirectUrl: selected.location });
      return;
    }
    const flow = await this.oauth.interaction(id, this.csrf(req, id), undefined, this.origin(req));
    const user = await this.oauth.workspaceUser(req.user as User, flow.payload.organizationId);
    const result = await this.oauth.consent(
      id,
      this.csrf(req, id),
      user,
      body.allow,
      this.origin(req),
      body.resume === true
    );
    res.clearCookie(this.oauth.cookieName(id), { path: new URL(this.oauth.settings().issuer).pathname });
    res.status(200).json(result);
  }
  @Post('register')
  async register(@Body() body: Record<string, unknown>, @Res() res: Response) {
    this.headers(res);
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.status(201).json(await this.oauth.register(body));
  }
  @Post('token')
  async token(@Body() body: Record<string, unknown>, @Req() req: Request, @Res() res: Response) {
    this.headers(res);
    res.setHeader('Access-Control-Allow-Origin', '*');
    if (!req.is('application/x-www-form-urlencoded')) throw new OAuthFailure('invalid_request', 'Use form encoding');
    res.status(200).json(await this.oauth.token(body, req.headers.authorization));
  }
  @Post('revoke')
  async revoke(@Body() body: Record<string, unknown>, @Req() req: Request, @Res() res: Response) {
    this.headers(res);
    res.setHeader('Access-Control-Allow-Origin', '*');
    if (!req.is('application/x-www-form-urlencoded')) throw new OAuthFailure('invalid_request', 'Use form encoding');
    await this.oauth.revoke(body, req.headers.authorization);
    res.status(200).end();
  }
  @Post('exchange')
  async exchange(@Body() body: Record<string, unknown>, @Req() req: Request, @Res() res: Response) {
    this.headers(res);
    res.status(200).json(await this.oauth.exchange(body, req.headers.authorization));
  }
  @Post('viewer')
  @UseGuards(JwtAuthGuard)
  @SetMetadata('mcpOAuthViewerMint', true)
  async viewer(@Body() body: ViewerInput, @Req() req: Request, @Res() res: Response) {
    this.headers(res);
    res.json(
      await this.oauth.viewer(
        req.headers['x-tooljet-delegation'] as string,
        req.headers['tj-workspace-id'] as string,
        body.app_id
      )
    );
  }
  @Get('connections')
  @UseGuards(JwtAuthGuard)
  async connections(@Req() req: Request, @Res() res: Response) {
    this.headers(res);
    res.json(await this.oauth.connections(req.user as User));
  }
  @Post('connections/:id/revoke')
  @UseGuards(JwtAuthGuard)
  async disconnect(@Param('id') id: string, @Req() req: Request, @Res() res: Response) {
    this.headers(res);
    await this.browserMutation(req);
    await this.oauth.disconnect(req.user as User, id);
    res.status(204).end();
  }
  @Options(['register', 'token', 'revoke'])
  preflight(@Res() res: Response) {
    this.oauth.assertEnabled();
    res.set({
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    });
    res.status(204).end();
  }
}

@Controller('.well-known')
@UseFilters(McpOAuthExceptionFilter)
export class McpOAuthMetadataController {
  constructor(private readonly oauth: McpOAuthService) {}
  @Get('oauth-authorization-server/{*path}')
  metadata(@Req() req: Request, @Res() res: Response) {
    const metadata = this.oauth.metadata();
    if (req.path !== `/.well-known/oauth-authorization-server${new URL(metadata.issuer).pathname}`) {
      throw new OAuthFailure('not_found', 'Unknown issuer', 404);
    }
    res.set({ 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'public, max-age=300' }).json(metadata);
  }
}
