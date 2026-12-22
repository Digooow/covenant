import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  type ActiveSessionsResponse,
  type AuthSessionResponse,
  type ForgotPasswordInput,
  ForgotPasswordSchema,
  type GenericMessageResponse,
  GenericMessageResponseSchema,
  type LoginAccountInput,
  LoginAccountSchema,
  type RegisterAccountInput,
  RegisterAccountSchema,
  type ResendEmailOtpInput,
  ResendEmailOtpSchema,
  type ResetPasswordOtpInput,
  ResetPasswordOtpSchema,
  type RevokeOtherSessionsResponse,
  type SessionBootstrapResponse,
  type AccountDataExport,
  type AccountProfile,
  type DeleteAccountInput,
  DeleteAccountSchema,
  type VerifyEmailOtpInput,
  VerifyEmailOtpSchema,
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
import { AccountGdprService } from './account-gdpr.service';
import { AuthService } from './auth.service';
import { clearAuthCookies, writeAuthCookies } from './session-cookies.util';
import { SessionService } from './session.service';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly sessionService: SessionService,
    private readonly accountGdpr: AccountGdprService,
  ) {}

  @Public()
  @Get('providers')
  getProviders() {
    return this.authService.getProvidersAvailability();
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('register')
  async register(
    @Body(new ZodValidationPipe(RegisterAccountSchema))
    body: RegisterAccountInput,
    @Req() req: RequestWithTrace,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthSessionResponse> {
    const result = await this.authService.register(body, req.traceId ?? null);
    writeAuthCookies(
      res,
      this.sessionService,
      result.sessionSid,
      result.refreshToken,
    );
    return result.session;
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  @Post('login')
  async login(
    @Body(new ZodValidationPipe(LoginAccountSchema)) body: LoginAccountInput,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthSessionResponse> {
    const clientIp = req.ip ?? 'unknown';
    const result = await this.authService.login(body, clientIp);
    writeAuthCookies(
      res,
      this.sessionService,
      result.sessionSid,
      result.refreshToken,
    );
    return result.session;
  }

  @Public()
  @Get('session')
  getSession(@Req() req: Request): Promise<SessionBootstrapResponse> {
    const { sessionCookieName, refreshCookieName } =
      this.sessionService.getCookieNames();
    const rawSid = readSessionCookie(req, sessionCookieName);
    const rawRefresh = readSessionCookie(req, refreshCookieName);
    return this.authService.getSessionBootstrap(rawSid, rawRefresh);
  }

  @Public()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  @Post('refresh')
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthSessionResponse> {
    const { sessionCookieName, refreshCookieName } =
      this.sessionService.getCookieNames();
    const rawSid = readSessionCookie(req, sessionCookieName);
    const rawRefresh = readSessionCookie(req, refreshCookieName);
    const result = await this.authService.refresh(rawRefresh, rawSid);
    writeAuthCookies(
      res,
      this.sessionService,
      result.sessionSid,
      result.refreshToken,
    );
    return result.session;
  }

  @Public()
  @HttpCode(HttpStatus.NO_CONTENT)
  @Post('logout')
  async logout(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    const { sessionCookieName, refreshCookieName } =
      this.sessionService.getCookieNames();
    const rawSid = readSessionCookie(req, sessionCookieName);
    const rawRefresh = readSessionCookie(req, refreshCookieName);

    await this.authService.logout(rawSid, rawRefresh);
    clearAuthCookies(res, this.sessionService);
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  @Post('verify-email')
  async verifyEmail(
    @Body(new ZodValidationPipe(VerifyEmailOtpSchema))
    body: VerifyEmailOtpInput,
    @Req() req: RequestWithTrace,
  ): Promise<GenericMessageResponse> {
    const result = await this.authService.verifyEmailOtp(
      body,
      req.traceId ?? null,
    );
    return GenericMessageResponseSchema.parse(result);
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  @Post('resend-verification')
  async resendVerification(
    @Body(new ZodValidationPipe(ResendEmailOtpSchema))
    body: ResendEmailOtpInput,
    @Req() req: RequestWithTrace,
  ): Promise<GenericMessageResponse> {
    const result = await this.authService.resendVerificationOtp(
      body,
      req.traceId ?? null,
    );
    return GenericMessageResponseSchema.parse(result);
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  @Post('forgot-password')
  async forgotPassword(
    @Body(new ZodValidationPipe(ForgotPasswordSchema))
    body: ForgotPasswordInput,
    @Req() req: RequestWithTrace,
  ): Promise<GenericMessageResponse> {
    const result = await this.authService.forgotPassword(
      body,
      req.traceId ?? null,
    );
    return GenericMessageResponseSchema.parse(result);
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  @Post('reset-password')
  async resetPassword(
    @Body(new ZodValidationPipe(ResetPasswordOtpSchema))
    body: ResetPasswordOtpInput,
    @Req() req: RequestWithTrace,
    @Res({ passthrough: true }) res: Response,
  ): Promise<GenericMessageResponse> {
    const result = await this.authService.resetPasswordWithOtp(
      body,
      req.traceId ?? null,
    );
    clearAuthCookies(res, this.sessionService);
    return GenericMessageResponseSchema.parse(result);
  }

  @Roles('PLAYER', 'MODERATOR', 'ADMIN')
  @Scopes('account:read')
  @Get('me')
  me(@CurrentAccount() account: AuthenticatedAccount): Promise<AccountProfile> {
    return this.authService.getMe(account.accountId);
  }

  @Roles('PLAYER', 'MODERATOR', 'ADMIN')
  @Scopes('account:read')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Get('me/export')
  exportMyData(
    @CurrentAccount() account: AuthenticatedAccount,
    @Req() req: RequestWithTrace,
  ): Promise<AccountDataExport> {
    return this.authService.exportAccountData(
      account.accountId,
      account.role,
      req.traceId ?? null,
    );
  }

  @Roles('PLAYER', 'MODERATOR', 'ADMIN')
  @Scopes('account:manage')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  @Delete('me')
  async deleteMyAccount(
    @CurrentAccount() account: AuthenticatedAccount,
    @Body(new ZodValidationPipe(DeleteAccountSchema)) body: DeleteAccountInput,
    @Req() req: RequestWithTrace,
    @Res({ passthrough: true }) res: Response,
  ): Promise<GenericMessageResponse> {
    const { sessionCookieName, refreshCookieName } =
      this.sessionService.getCookieNames();
    // Exclusão irreversível: o cookie sozinho não basta, o serviço exige
    // nome de jogador + senha, TOTP ou login recente.
    const result = await this.accountGdpr.confirmAndDeleteAccount({
      accountId: account.accountId,
      input: body,
      rawSid: readSessionCookie(req, sessionCookieName),
      rawRefreshToken: readSessionCookie(req, refreshCookieName),
      actorRole: account.role,
      traceId: req.traceId ?? null,
    });
    clearAuthCookies(res, this.sessionService);
    return GenericMessageResponseSchema.parse(result);
  }

  @Roles('PLAYER', 'MODERATOR', 'ADMIN')
  @Scopes('account:read')
  @Get('sessions')
  getActiveSessions(
    @CurrentAccount() account: AuthenticatedAccount,
  ): Promise<ActiveSessionsResponse> {
    return this.authService.listActiveSessions(
      account.accountId,
      account.familyId,
    );
  }

  @Roles('PLAYER', 'MODERATOR', 'ADMIN')
  @Scopes('account:manage')
  @HttpCode(HttpStatus.OK)
  @Post('sessions/revoke-others')
  revokeOtherSessions(
    @CurrentAccount() account: AuthenticatedAccount,
  ): Promise<RevokeOtherSessionsResponse> {
    return this.authService.revokeOtherSessions(
      account.accountId,
      account.familyId,
    );
  }
}
