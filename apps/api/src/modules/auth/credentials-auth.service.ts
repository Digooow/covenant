import { randomUUID } from 'node:crypto';
import {
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  OnModuleInit,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type {
  AccountProfile,
  LoginAccountInput,
  RegisterAccountInput,
} from '@covenant/shared';
import * as argon2 from 'argon2';
import { CryptoService } from '../../common/security/crypto.service';
import { StructuredLoggerService } from '../../common/telemetry/structured-logger.service';
import type { ApiEnvConfig } from '../../config/env.schema';
import { RedisService } from '../../infra/redis.service';
import {
  AccountSessionIssuer,
  type AuthSessionWithCookies,
  resolveProvidersAvailability,
} from './account-session-issuer.service';
import { AccountRepository } from './account.repository';
import { AuthOutboxPublisher } from './auth-outbox-publisher.service';
import { OtpService } from './otp.service';
import { SessionService } from './session.service';

const LOGIN_MAX_FAILURES = 5;
const LOGIN_MAX_EMAIL_FAILURES = 10;
const LOGIN_LOCK_WINDOW_SEC = 300;

@Injectable()
export class CredentialsAuthService implements OnModuleInit {
  private dummyPasswordHash: string | null = null;

  constructor(
    private readonly accountRepository: AccountRepository,
    private readonly redis: RedisService,
    private readonly crypto: CryptoService,
    private readonly sessionService: SessionService,
    private readonly otpService: OtpService,
    private readonly sessionIssuer: AccountSessionIssuer,
    private readonly outboxPublisher: AuthOutboxPublisher,
    private readonly config: ConfigService<ApiEnvConfig, true>,
    private readonly logger: StructuredLoggerService,
  ) {}

  async onModuleInit(): Promise<void> {
    this.dummyPasswordHash ??= await argon2.hash('covenant-timing-shield-key', {
      type: argon2.argon2id,
    });
  }

  async register(
    input: RegisterAccountInput,
    traceId: string | null,
  ): Promise<AuthSessionWithCookies> {
    const passwordHash = await argon2.hash(input.password, {
      type: argon2.argon2id,
    });
    const rawRefresh = this.sessionIssuer.generateOpaqueRefreshToken();
    const tokenHash = this.crypto.sha256Hex(rawRefresh);
    const familyId = randomUUID();
    const expiresAt = this.sessionIssuer.computeRefreshExpiry();
    const otpDraft = this.otpService.createOtpDraft('verify', input.email);
    const accountId = randomUUID();

    const result =
      await this.accountRepository.registerAccountWithSessionAndOutbox({
        accountId,
        username: input.username,
        email: input.email,
        passwordHash,
        refreshToken: { tokenHash, familyId, expiresAt },
        worldOutboxEvent: this.outboxPublisher.buildAccountRegisteredWorldEvent(
          {
            accountId,
            username: input.username,
            traceId,
          },
        ),
        emailOutboxEvent: this.outboxPublisher.buildEncryptedEmailEvent({
          aggregateId: accountId,
          template: 'email_verification_otp',
          toEmail: input.email,
          username: input.username,
          subject: 'Covenant — Código de verificação de conta',
          otpCode: otpDraft.code,
          traceId,
        }),
      });

    if (result.status === 'conflict') {
      throw new ConflictException('Nome de jogador ou e-mail já cadastrado.');
    }

    await this.otpService.persistOtpDraft(otpDraft);
    this.sessionIssuer.recordRegistration('password');

    const { rawSid, session } = await this.sessionService.createSession({
      accountId: result.account.id,
      username: result.account.username,
      familyId,
      state: 'AUTHENTICATED',
      mfaMethods: [],
    });

    return {
      session: this.sessionService.buildAuthSessionResponse(
        result.account,
        session.state,
        session.mfaMethods,
      ),
      sessionSid: rawSid,
      refreshToken: rawRefresh,
    };
  }

  async login(
    input: LoginAccountInput,
    clientIp: string,
  ): Promise<AuthSessionWithCookies> {
    const attemptKey = this.loginAttemptKey(clientIp, input.email);
    const emailAttemptKey = this.loginEmailAttemptKey(input.email);
    await this.reserveLoginAttempt(clientIp, attemptKey, emailAttemptKey);

    const account = await this.accountRepository.findAuthRecordByEmail(
      input.email,
    );

    if (!account?.passwordHash) {
      const dummyHash = await this.getDummyHash();
      await argon2.verify(dummyHash, input.password).catch(() => false);
      throw new UnauthorizedException('Credenciais inválidas.');
    }
    const valid = await argon2.verify(account.passwordHash, input.password);
    if (!valid) {
      throw new UnauthorizedException('Credenciais inválidas.');
    }
    await this.redis.delKeys(attemptKey, emailAttemptKey);
    const { session, sessionSid, refreshToken } =
      await this.sessionIssuer.issueAuthenticatedOrMfaSession(account);
    return { session, sessionSid, refreshToken };
  }

  async getMe(accountId: string): Promise<AccountProfile> {
    const account =
      await this.accountRepository.findSessionRecordById(accountId);

    if (!account) {
      throw new UnauthorizedException('Conta não encontrada.');
    }

    return this.sessionService.toAccountProfile(account);
  }

  getProvidersAvailability(): {
    readonly googleEnabled: boolean;
    readonly webauthnEnabled: boolean;
  } {
    return resolveProvidersAvailability(this.config);
  }

  private async getDummyHash(): Promise<string> {
    this.dummyPasswordHash ??= await argon2.hash('covenant-timing-shield-key', {
      type: argon2.argon2id,
    });
    return this.dummyPasswordHash;
  }

  /**
   * Reserva a tentativa antes do argon2 (INCR atômico), como no 2FA: ler o
   * contador, verificar e só depois somar deixava uma rajada paralela inteira
   * passar do limite. A contagem é zerada só no login bem-sucedido.
   */
  private async reserveLoginAttempt(
    clientIp: string,
    attemptKey: string,
    emailAttemptKey: string,
  ): Promise<void> {
    const [ipAttempt, emailAttempt] = await Promise.all([
      this.redis.incrementCounterWithTtl(attemptKey, LOGIN_LOCK_WINDOW_SEC),
      this.redis.incrementCounterWithTtl(
        emailAttemptKey,
        LOGIN_LOCK_WINDOW_SEC,
      ),
    ]);
    if (
      ipAttempt <= LOGIN_MAX_FAILURES &&
      emailAttempt <= LOGIN_MAX_EMAIL_FAILURES
    ) {
      return;
    }
    const ipHash = this.crypto.sha256Hex(clientIp).slice(0, 12);
    this.logger.emitEvent(
      'warn',
      `Login rate guard blocked excessive failed attempts (ipHash=${ipHash})`,
      {
        context: CredentialsAuthService.name,
        errorCode: 'LOGIN_RATE_LIMIT_HIT',
      },
    );
    throw new HttpException(
      'Muitas tentativas de login falharam. Aguarde alguns minutos e tente novamente.',
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }

  private loginAttemptKey(clientIp: string, email: string): string {
    const hash = this.crypto.sha256Hex(`${clientIp}:${email}`);
    return `login_fail:${hash}`;
  }

  private loginEmailAttemptKey(email: string): string {
    return `login_fail_email:${this.crypto.sha256Hex(email)}`;
  }
}
