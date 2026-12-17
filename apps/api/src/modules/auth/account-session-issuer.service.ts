import { randomBytes, randomUUID } from 'node:crypto';
import {
  Inject,
  Injectable,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AuthSessionResponse, MfaMethod } from '@covenant/shared';
import { CryptoService } from '../../common/security/crypto.service';
import {
  TELEMETRY_METRICS_PORT,
  type TelemetryMetricsPort,
} from '../../common/telemetry/telemetry.port';
import type { ApiEnvConfig } from '../../config/env.schema';
import type { AccountAuthRecord } from './account.repository';
import { AuthTokenRepository } from './auth-token.repository';
import { type SessionAccountRecord, SessionService } from './session.service';

export interface AuthSessionWithCookies {
  readonly session: AuthSessionResponse;
  readonly sessionSid: string;
  readonly refreshToken: string | null;
}

export interface IssuedAccountSession extends AuthSessionWithCookies {
  readonly requiresMfa: boolean;
}

export function resolveProvidersAvailability(
  config: ConfigService<ApiEnvConfig, true>,
): {
  readonly googleEnabled: boolean;
  readonly webauthnEnabled: boolean;
} {
  const googleId = config.get('GOOGLE_CLIENT_ID', { infer: true }).trim();
  const googleSecret = config
    .get('GOOGLE_CLIENT_SECRET', { infer: true })
    .trim();
  return {
    googleEnabled: Boolean(googleId && googleSecret),
    webauthnEnabled: true,
  };
}

@Injectable()
export class AccountSessionIssuer {
  constructor(
    private readonly authTokenRepository: AuthTokenRepository,
    private readonly crypto: CryptoService,
    private readonly sessionService: SessionService,
    private readonly config: ConfigService<ApiEnvConfig, true>,
    @Optional()
    @Inject(TELEMETRY_METRICS_PORT)
    private readonly telemetry?: TelemetryMetricsPort,
  ) {}

  recordRegistration(method: 'password' | 'google'): void {
    this.telemetry?.recordBusinessRegistration?.(method);
  }

  recordLogin(
    method: 'password' | 'google' | 'passkey',
    mfaEnabled: boolean,
  ): void {
    this.telemetry?.recordBusinessLogin?.(method, mfaEnabled);
  }

  resolveMfaMethods(account: {
    readonly mfaEnabled: boolean;
    readonly totpSecretEncrypted: string | null;
    readonly passkeys: readonly { readonly id: string }[];
  }): MfaMethod[] {
    const mfaMethods: MfaMethod[] = [];
    if (account.mfaEnabled && account.totpSecretEncrypted) {
      mfaMethods.push('totp', 'backup_code');
    }
    if (account.mfaEnabled && account.passkeys.length > 0) {
      mfaMethods.push('passkey');
    }
    return mfaMethods;
  }

  generateOpaqueRefreshToken(): string {
    return randomBytes(48).toString('hex');
  }

  computeRefreshExpiry(): Date {
    const days = this.config.get('REFRESH_TTL_DAYS', { infer: true });
    return new Date(Date.now() + days * 86_400_000);
  }

  async createRefreshTokenRecord(
    accountId: string,
    familyId: string,
  ): Promise<string> {
    const rawRefresh = this.generateOpaqueRefreshToken();
    await this.authTokenRepository.createRefreshToken({
      accountId,
      tokenHash: this.crypto.sha256Hex(rawRefresh),
      familyId,
      expiresAt: this.computeRefreshExpiry(),
    });
    return rawRefresh;
  }

  async issueAuthenticatedOrMfaSession(
    account: AccountAuthRecord,
    loginMethod: 'password' | 'google' = 'password',
  ): Promise<IssuedAccountSession> {
    const mfaMethods = this.resolveMfaMethods(account);
    const requiresMfa = account.mfaEnabled && mfaMethods.length > 0;
    const familyId = randomUUID();
    const rawRefresh = requiresMfa
      ? null
      : await this.createRefreshTokenRecord(account.id, familyId);

    const { rawSid, session } = await this.sessionService.createSession({
      accountId: account.id,
      username: account.username,
      role: account.role ?? 'PLAYER',
      familyId,
      state: requiresMfa ? 'MFA_PENDING' : 'AUTHENTICATED',
      mfaMethods,
    });
    this.recordLogin(loginMethod, requiresMfa);

    return {
      session: this.sessionService.buildAuthSessionResponse(
        account,
        session.state,
        session.mfaMethods,
      ),
      sessionSid: rawSid,
      refreshToken: rawRefresh,
      requiresMfa,
    };
  }

  async promoteMfaPendingSession(
    rawSid: string,
    account: SessionAccountRecord,
  ): Promise<{
    readonly session: AuthSessionResponse;
    readonly refreshToken: string;
    readonly sessionSid: string;
  }> {
    const promoted = await this.sessionService.promoteVerifiedSession(
      rawSid,
      account.id,
    );
    if (!promoted) {
      throw new UnauthorizedException('Sessão expirada. Faça login novamente.');
    }

    const refreshToken = await this.createRefreshTokenRecord(
      account.id,
      promoted.familyId,
    );

    const session = this.sessionService.buildAuthSessionResponse(
      account,
      'AUTHENTICATED',
      promoted.mfaMethods,
    );

    return {
      session,
      refreshToken,
      sessionSid: promoted.rawSid ?? rawSid,
    };
  }
}
