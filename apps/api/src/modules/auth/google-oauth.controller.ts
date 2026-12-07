import {
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  type GoogleOAuthCallbackQuery,
  GoogleOAuthCallbackQuerySchema,
} from '@covenant/shared';
import type { Request, Response } from 'express';
import {
  type AuthenticatedAccount,
  CurrentAccount,
} from '../../common/decorators/current-account.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { Roles, Scopes } from '../../common/decorators/rbac.decorator';
import { readSessionCookie } from '../../common/guards/session-auth.guard';
import type { RequestWithTrace } from '../../common/middleware/correlation.middleware';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { GoogleOAuthService } from './google-oauth.service';
import {
  clearOAuthBindCookie,
  writeAuthCookies,
  writeOAuthBindCookie,
} from './session-cookies.util';
import { SessionService } from './session.service';

@Controller('auth/google')
export class GoogleOAuthController {
  constructor(
    private readonly googleOAuth: GoogleOAuthService,
    private readonly sessionService: SessionService,
  ) {}

  @Public()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Get('start')
  async startGoogleAuth(
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    const { sessionCookieName } = this.sessionService.getCookieNames();
    const rawSid = readSessionCookie(req, sessionCookieName);
    const existingSession =
      await this.sessionService.getSessionByRawSid(rawSid);
    const linkAccountId =
      existingSession?.state === 'AUTHENTICATED'
        ? existingSession.accountId
        : null;

    const { authorizeUrl, bindCookieValue } =
      await this.googleOAuth.createAuthorizationRequest(linkAccountId);

    writeOAuthBindCookie(res, this.sessionService, bindCookieValue);
    res.redirect(authorizeUrl);
  }

  @Public()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Get('callback')
  async handleGoogleCallback(
    @Query(new ZodValidationPipe(GoogleOAuthCallbackQuerySchema))
    query: GoogleOAuthCallbackQuery,
    @Req() req: RequestWithTrace,
    @Res() res: Response,
  ): Promise<void> {
    const baseRedirect = this.googleOAuth.getFrontendRedirectBase();
    const oauthBindCookieName = clearOAuthBindCookie(res, this.sessionService);
    const bindCookie = readSessionCookie(req, oauthBindCookieName);

    if (query.error || !query.code || !query.state) {
      res.redirect(`${baseRedirect}/?authError=google_cancelled`);
      return;
    }

    try {
      const outcome = await this.googleOAuth.handleCallback({
        code: query.code,
        state: query.state,
        bindCookieValue: bindCookie,
        traceId: req.traceId ?? null,
      });

      if (outcome.sessionSid) {
        writeAuthCookies(
          res,
          this.sessionService,
          outcome.sessionSid,
          outcome.refreshToken ?? null,
        );
      }

      res.redirect(outcome.redirectUrl);
    } catch {
      res.redirect(`${baseRedirect}/?authError=google_auth_failed`);
    }
  }

  @Roles('PLAYER', 'MODERATOR', 'ADMIN')
  @Scopes('account:manage')
  @HttpCode(HttpStatus.NO_CONTENT)
  @Delete()
  async unlinkGoogle(
    @CurrentAccount() account: AuthenticatedAccount,
  ): Promise<void> {
    await this.googleOAuth.unlinkGoogle(account.accountId);
  }
}
