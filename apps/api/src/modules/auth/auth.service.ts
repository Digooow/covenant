import { Injectable, OnModuleInit } from '@nestjs/common';
import type {
  AccountRole,
  ForgotPasswordInput,
  LoginAccountInput,
  RegisterAccountInput,
  ResendEmailOtpInput,
  ResetPasswordOtpInput,
  VerifyEmailOtpInput,
} from '@covenant/shared';
import { AccountGdprService } from './account-gdpr.service';
import { AccountRecoveryService } from './account-recovery.service';
import { CredentialsAuthService } from './credentials-auth.service';
import { SessionManagementService } from './session-management.service';
import { TokenRefreshService } from './token-refresh.service';

export type { AuthSessionWithCookies } from './account-session-issuer.service';

@Injectable()
export class AuthService implements OnModuleInit {
  constructor(
    private readonly credentialsAuth: CredentialsAuthService,
    private readonly tokenRefresh: TokenRefreshService,
    private readonly accountRecovery: AccountRecoveryService,
    private readonly sessionManagement: SessionManagementService,
    private readonly accountGdpr: AccountGdprService,
  ) {}

  onModuleInit = () => this.credentialsAuth.onModuleInit();

  register = (input: RegisterAccountInput, traceId: string | null) =>
    this.credentialsAuth.register(input, traceId);

  login = (input: LoginAccountInput, clientIp: string) =>
    this.credentialsAuth.login(input, clientIp);

  getSessionBootstrap = (rawSid?: string, rawRefreshToken?: string) =>
    this.tokenRefresh.getSessionBootstrap(rawSid, rawRefreshToken);

  refresh = (rawRefreshToken?: string, previousRawSid?: string) =>
    this.tokenRefresh.refresh(rawRefreshToken, previousRawSid);

  logout = (rawSid?: string, rawRefreshToken?: string) =>
    this.tokenRefresh.logout(rawSid, rawRefreshToken);

  verifyEmailOtp = (input: VerifyEmailOtpInput, traceId: string | null) =>
    this.accountRecovery.verifyEmailOtp(input, traceId);

  resendVerificationOtp = (
    input: ResendEmailOtpInput,
    traceId: string | null,
  ) => this.accountRecovery.resendVerificationOtp(input, traceId);

  forgotPassword = (input: ForgotPasswordInput, traceId: string | null) =>
    this.accountRecovery.forgotPassword(input, traceId);

  resetPasswordWithOtp = (
    input: ResetPasswordOtpInput,
    traceId: string | null,
  ) => this.accountRecovery.resetPasswordWithOtp(input, traceId);

  getMe = (accountId: string) => this.credentialsAuth.getMe(accountId);

  getProvidersAvailability = () =>
    this.credentialsAuth.getProvidersAvailability();

  getSecurityOverview = (accountId: string) =>
    this.sessionManagement.getSecurityOverview(accountId);

  listActiveSessions = (accountId: string, currentFamilyId: string) =>
    this.sessionManagement.listActiveSessions(accountId, currentFamilyId);

  revokeOtherSessions = (accountId: string, currentFamilyId: string) =>
    this.sessionManagement.revokeOtherSessions(accountId, currentFamilyId);

  purgeExpiredTokensAndEvents = (now?: Date) =>
    this.sessionManagement.purgeExpiredTokensAndEvents(now);

  exportAccountData = (
    accountId: string,
    actorRole?: AccountRole,
    traceId?: string | null,
  ) => this.accountGdpr.exportAccountData(accountId, actorRole, traceId);

  deleteAccount = (
    accountId: string,
    rawSid?: string,
    rawRefreshToken?: string,
    actorRole?: AccountRole,
    traceId?: string | null,
  ) =>
    this.accountGdpr.deleteAccount(
      accountId,
      rawSid,
      rawRefreshToken,
      actorRole,
      traceId,
    );
}
