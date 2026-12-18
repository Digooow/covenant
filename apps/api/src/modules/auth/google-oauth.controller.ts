import {
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Optional,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  type GoogleOAuthCallbackQuery,
  GoogleOAuthCallbackQuerySchema,
  type GoogleOAuthStartQuery,
  GoogleOAuthStartQuerySchema,
  formatUnknownError,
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
import { StructuredLoggerService } from '../../common/telemetry/structured-logger.service';
import { GoogleOAuthService } from './google-oauth.service';
import {
  clearOAuthBindCookie,
  writeAuthCookies,
  writeOAuthBindCookie,
} from './session-cookies.util';
import { SessionService } from './session.service';

const LOG_CONTEXT = 'GoogleOAuthController';

@Controller('auth/google')
export class GoogleOAuthController {
  constructor(
    private readonly googleOAuth: GoogleOAuthService,
    private readonly sessionService: SessionService,
    @Optional() private readonly logger?: StructuredLoggerService,
  ) {}

  @Public()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Get('start')
  async startGoogleAuth(
    @Query(new ZodValidationPipe(GoogleOAuthStartQuerySchema))
    query: GoogleOAuthStartQuery,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    if (!this.googleOAuth.isConfigured()) {
      res.redirect(
        this.googleOAuth.buildFrontendErrorRedirect(
          'google_not_configured',
          query.returnTo,
        ),
      );
      return;
    }

    const { sessionCookieName } = this.sessionService.getCookieNames();
    const rawSid = readSessionCookie(req, sessionCookieName);
    const existingSession =
      await this.sessionService.getSessionByRawSid(rawSid);
    const linkAccountId =
      existingSession?.state === 'AUTHENTICATED'
        ? existingSession.accountId
        : null;

    const { authorizeUrl, bindCookieValue } =
      await this.googleOAuth.createAuthorizationRequest(
        linkAccountId,
        query.returnTo,
      );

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
    const oauthBindCookieName = clearOAuthBindCookie(res, this.sessionService);
    const bindCookie = readSessionCookie(req, oauthBindCookieName);

    if (query.error || !query.code || !query.state) {
      const returnPath = query.state
        ? await this.googleOAuth.consumeCancelledReturnPath(query.state)
        : '/';
      res.redirect(
        this.googleOAuth.buildFrontendErrorRedirect(
          'google_cancelled',
          returnPath,
        ),
      );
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
    } catch (error) {
      this.logger?.warn(
        {
          message: 'Falha no callback do login com Google.',
          traceId: req.traceId ?? null,
          reason: formatUnknownError(error),
        },
        LOG_CONTEXT,
      );
      res.redirect(
        this.googleOAuth.buildFrontendErrorRedirect('google_auth_failed'),
      );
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
