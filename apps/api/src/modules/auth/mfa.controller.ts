import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  type AuthSessionResponse,
  type DisableTotpInput,
  DisableTotpSchema,
  type GenericMessageResponse,
  GenericMessageResponseSchema,
  type MfaChallengeVerifyInput,
  MfaChallengeVerifySchema,
  PasskeyIdParamSchema,
  type PasskeyLoginOptionsInput,
  PasskeyLoginOptionsSchema,
  type PasskeyLoginVerifyInput,
  PasskeyLoginVerifySchema,
  type PasskeyRegisterVerifyInput,
  PasskeyRegisterVerifySchema,
  type PasskeySummary,
  type SecurityOverviewResponse,
  type TotpCodeInput,
  TotpCodeInputSchema,
  type TotpEnableResponse,
  type TotpSetupResponse,
} from '@covenant/shared';
import type { Request, Response } from 'express';
import { AllowMfaPending } from '../../common/decorators/allow-mfa-pending.decorator';
import {
  type AuthenticatedAccount,
  CurrentAccount,
} from '../../common/decorators/current-account.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { Roles, Scopes } from '../../common/decorators/rbac.decorator';
import { readSessionCookie } from '../../common/guards/session-auth.guard';
import type { RequestWithTrace } from '../../common/middleware/correlation.middleware';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { AuthService } from './auth.service';
import { MfaTotpService } from './mfa-totp.service';
import { PasskeyService } from './passkey.service';
import { writeAuthCookies } from './session-cookies.util';
import { SessionService } from './session.service';

@Controller('auth')
export class MfaController {
  constructor(
    private readonly authService: AuthService,
    private readonly totpService: MfaTotpService,
    private readonly passkeyService: PasskeyService,
    private readonly sessionService: SessionService,
  ) {}

  @Roles('PLAYER', 'MODERATOR', 'ADMIN')
  @Scopes('account:read')
  @Get('security/overview')
  getSecurityOverview(
    @CurrentAccount() account: AuthenticatedAccount,
  ): Promise<SecurityOverviewResponse> {
    return this.authService.getSecurityOverview(account.accountId);
  }

  @Roles('PLAYER', 'MODERATOR', 'ADMIN')
  @Scopes('account:manage')
  @Post('mfa/totp/setup')
  setupTotp(
    @CurrentAccount() account: AuthenticatedAccount,
  ): Promise<TotpSetupResponse> {
    return this.totpService.initiateSetup(account.accountId);
  }

  @Roles('PLAYER', 'MODERATOR', 'ADMIN')
  @Scopes('account:manage')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  @Post('mfa/totp/enable')
  enableTotp(
    @CurrentAccount() account: AuthenticatedAccount,
    @Body(new ZodValidationPipe(TotpCodeInputSchema)) body: TotpCodeInput,
    @Req() req: RequestWithTrace,
  ): Promise<TotpEnableResponse> {
    return this.totpService.confirmEnable(
      account.accountId,
      body.code,
      req.traceId ?? null,
    );
  }

  @Roles('PLAYER', 'MODERATOR', 'ADMIN')
  @Scopes('account:manage')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  @Post('mfa/totp/disable')
  async disableTotp(
    @CurrentAccount() account: AuthenticatedAccount,
    @Body(new ZodValidationPipe(DisableTotpSchema)) body: DisableTotpInput,
    @Req() req: RequestWithTrace,
  ): Promise<GenericMessageResponse> {
    const result = await this.totpService.disableTotp(
      account.accountId,
      body,
      req.traceId ?? null,
    );
    return GenericMessageResponseSchema.parse(result);
  }

  @Roles('PLAYER', 'MODERATOR', 'ADMIN')
  @Scopes('account:manage')
  @AllowMfaPending()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  @Post('mfa/verify')
  async verifyMfaChallenge(
    @CurrentAccount() account: AuthenticatedAccount,
    @Body(new ZodValidationPipe(MfaChallengeVerifySchema))
    body: MfaChallengeVerifyInput,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthSessionResponse> {
    const { sessionCookieName } = this.sessionService.getCookieNames();
    const rawSid = readSessionCookie(req, sessionCookieName);
    const result = await this.totpService.verifyChallengeAndPromote(
      rawSid,
      account.accountId,
      body,
    );
    const nextSid = result.sessionSid ?? rawSid;
    if (nextSid) {
      writeAuthCookies(res, this.sessionService, nextSid, result.refreshToken);
    }
    return result.session;
  }

  @Roles('PLAYER', 'MODERATOR', 'ADMIN')
  @Scopes('account:read')
  @Get('passkeys')
  async listPasskeys(
    @CurrentAccount() account: AuthenticatedAccount,
  ): Promise<{ readonly passkeys: PasskeySummary[] }> {
    const passkeys = await this.passkeyService.listPasskeys(account.accountId);
    return { passkeys };
  }

  @Roles('PLAYER', 'MODERATOR', 'ADMIN')
  @Scopes('account:manage')
  @Post('passkeys/register/options')
  passkeyRegisterOptions(@CurrentAccount() account: AuthenticatedAccount) {
    return this.passkeyService.generateRegisterOptions(account.accountId);
  }

  @Roles('PLAYER', 'MODERATOR', 'ADMIN')
  @Scopes('account:manage')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('passkeys/register/verify')
  passkeyRegisterVerify(
    @CurrentAccount() account: AuthenticatedAccount,
    @Body(new ZodValidationPipe(PasskeyRegisterVerifySchema))
    body: PasskeyRegisterVerifyInput,
  ): Promise<PasskeySummary> {
    return this.passkeyService.verifyAndSaveRegistration(
      account.accountId,
      body,
    );
  }

  @Roles('PLAYER', 'MODERATOR', 'ADMIN')
  @Scopes('account:manage')
  @HttpCode(HttpStatus.NO_CONTENT)
  @Delete('passkeys/:id')
  async deletePasskey(
    @CurrentAccount() account: AuthenticatedAccount,
    @Param('id', new ZodValidationPipe(PasskeyIdParamSchema))
    passkeyId: string,
  ): Promise<void> {
    await this.passkeyService.deletePasskey(account.accountId, passkeyId);
  }

  @Public()
  @AllowMfaPending()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  @Post('passkeys/login/options')
  async passkeyLoginOptions(
    @Body(new ZodValidationPipe(PasskeyLoginOptionsSchema))
    body: PasskeyLoginOptionsInput,
    @Req() req: Request,
  ) {
    const { sessionCookieName } = this.sessionService.getCookieNames();
    const rawSid = readSessionCookie(req, sessionCookieName);
    const activeSession = await this.sessionService.getSessionByRawSid(rawSid);
    return this.passkeyService.generateLoginOptions({
      email: body.email,
      pendingAccountId:
        activeSession?.state === 'MFA_PENDING'
          ? activeSession.accountId
          : undefined,
    });
  }

  @Public()
  @AllowMfaPending()
  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  @Post('passkeys/login/verify')
  async passkeyLoginVerify(
    @Body(new ZodValidationPipe(PasskeyLoginVerifySchema))
    body: PasskeyLoginVerifyInput,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthSessionResponse> {
    const { sessionCookieName } = this.sessionService.getCookieNames();
    const rawSid = readSessionCookie(req, sessionCookieName);
    const result = await this.passkeyService.verifyLoginAssertion(body, rawSid);
    writeAuthCookies(
      res,
      this.sessionService,
      result.sessionSid,
      result.refreshToken,
    );
    return result.session;
  }
}
