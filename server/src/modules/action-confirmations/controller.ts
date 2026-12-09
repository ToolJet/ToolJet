import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { JwtAuthGuard } from '@modules/session/guards/jwt-auth.guard';
import { User } from '@entities/user.entity';
import { ActionConfirmationsService, ConfirmationStatus } from './service';
import { ApproveConfirmationDto } from './dto';
import { confirmPageHeaders, newNonce, renderConfirmPage, renderMessagePage } from './page';

/**
 * Whether the browser is opening the page as a window of its own: a popup or a tab, from ToolJet or typed in. Page
 * code can't make a request look like this: fetch can't, and a frame or object load says so. The one-time key is
 * handed out only here, so a script on a ToolJet page can't get it, even one that knows the password. Same-site counts:
 * the frontend may be on another port or subdomain of the API (development, split hosting).
 */
export function isOwnWindowLoad(req: Pick<Request, 'method' | 'headers'>): boolean {
  const { 'sec-fetch-mode': mode, 'sec-fetch-dest': dest, 'sec-fetch-site': site } = req.headers;
  return (
    req.method === 'GET' &&
    mode === 'navigate' &&
    dest === 'document' &&
    (site === 'same-origin' || site === 'same-site' || site === 'none')
  );
}

/**
 * The confirm window for held-back admin actions (interceptor.ts). The page and its approval don't use the login
 * cookie: the password and the page's one-time key prove who confirms, and the confirmation can only be used by the
 * session that asked for it.
 */
@Controller('action-confirmations')
export class ActionConfirmationsController {
  constructor(private readonly confirmations: ActionConfirmationsService) {}

  @Get(':id/page')
  async page(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request, @Res() res: Response) {
    const nonce = newNonce();
    res.set(confirmPageHeaders(nonce));
    if (!isOwnWindowLoad(req)) {
      res
        .status(HttpStatus.FORBIDDEN)
        .send(renderMessagePage(nonce, 'Open this in its own window', 'ToolJet opens this page in a popup for you.'));
      return;
    }
    const opened = await this.confirmations.openWindow(id);
    if (!opened) {
      res
        .status(HttpStatus.GONE)
        .send(
          renderMessagePage(
            nonce,
            'This confirmation has ended',
            'It expired, was already confirmed, or had too many wrong passwords. Start the action again.'
          )
        );
      return;
    }
    res.status(HttpStatus.OK).send(
      renderConfirmPage({
        nonce,
        confirmation: opened.confirmation,
        pageKey: opened.pageKey,
        approveUrl: `${req.baseUrl}${req.path.replace(/\/page$/, '/approve')}`,
      })
    );
  }

  @Post(':id/approve')
  @HttpCode(HttpStatus.NO_CONTENT)
  async approve(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ApproveConfirmationDto,
    @Res({ passthrough: true }) res: Response
  ) {
    res.set({ 'Cache-Control': 'no-store' });
    const result = await this.confirmations.approve(id, body?.pageKey, body?.password);
    if (result === 'approved') return;
    if (result === 'wrong-password') throw new HttpException('Wrong password. Try again.', HttpStatus.UNAUTHORIZED);
    if (result === 'wrong-key') {
      throw new HttpException('This window is out of date. Use the newest confirm window.', HttpStatus.FORBIDDEN);
    }
    throw new HttpException('This confirmation has ended. Start the action again.', HttpStatus.GONE);
  }

  /** For the page that asked: has the user confirmed yet? */
  @Get(':id')
  @UseGuards(JwtAuthGuard)
  async status(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request): Promise<{ status: ConfirmationStatus }> {
    const user = req.user as User;
    const status = await this.confirmations.status(id, user.id, user.sessionId);
    if (!status) throw new NotFoundException();
    return { status };
  }
}
