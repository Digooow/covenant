import {
  HttpException,
  HttpStatus,
  UnauthorizedException,
} from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { CryptoService } from '../../common/security/crypto.service';
import type { StructuredLoggerService } from '../../common/telemetry/structured-logger.service';
import type { ApiEnvConfig } from '../../config/env.schema';
import type { RedisService } from '../../infra/redis.service';
import type { AccountSessionIssuer } from './account-session-issuer.service';
import type { AccountRepository } from './account.repository';
import type { AuthOutboxPublisher } from './auth-outbox-publisher.service';
import { CredentialsAuthService } from './credentials-auth.service';
import type { OtpService } from './otp.service';
import type { SessionService } from './session.service';

// Regra documentada em docs/13 §3.4: 5 falhas bloqueiam por 5 minutos por (ip, e-mail).
const DOCUMENTED_MAX_FAILURES = 5;
const DOCUMENTED_MAX_EMAIL_FAILURES = 10;
const DOCUMENTED_LOCK_WINDOW_SEC = 300;
const CLIENT_IP = '203.0.113.10';
const LOGIN_INPUT = { email: 'elena@example.com', password: 'senha-errada' };

interface LoginHarness {
  readonly service: CredentialsAuthService;
  readonly findAuthRecordByEmail: jest.Mock;
  readonly incrementCounterWithTtl: jest.Mock;
  readonly emitEvent: jest.Mock;
}

function createHarness(
  storedFailures: number,
  storedEmailFailures = 0,
): LoginHarness {
  const findAuthRecordByEmail = jest.fn().mockResolvedValue(null);
  const incrementCounterWithTtl = jest.fn().mockResolvedValue(1);
  const emitEvent = jest.fn();
  const redis = {
    getString: jest.fn((key: string) => {
      if (key.startsWith('login_fail_email:')) {
        return Promise.resolve(String(storedEmailFailures));
      }
      return Promise.resolve(
        key.startsWith('login_fail:') ? String(storedFailures) : null,
      );
    }),
    incrementCounterWithTtl,
    delKeys: jest.fn().mockResolvedValue(undefined),
  } as unknown as RedisService;
  const crypto = {
    sha256Hex: jest.fn((value: string) => `sha256:${value}`),
  } as unknown as CryptoService;
  const service = new CredentialsAuthService(
    { findAuthRecordByEmail } as unknown as AccountRepository,
    redis,
    crypto,
    {} as SessionService,
    {} as OtpService,
    {} as AccountSessionIssuer,
    {} as AuthOutboxPublisher,
    {} as ConfigService<ApiEnvConfig, true>,
    { emitEvent } as unknown as StructuredLoggerService,
  );
  return { service, findAuthRecordByEmail, incrementCounterWithTtl, emitEvent };
}

async function captureLoginError(harness: LoginHarness): Promise<unknown> {
  return harness.service.login(LOGIN_INPUT, CLIENT_IP).then(
    () => null,
    (error: unknown) => error,
  );
}

describe('CredentialsAuthService login lockout', () => {
  it('blocks the login with 429 once the documented failure limit is reached', async () => {
    const harness = createHarness(DOCUMENTED_MAX_FAILURES);

    const error = await captureLoginError(harness);

    expect(error).toBeInstanceOf(HttpException);
    expect((error as HttpException).getStatus()).toBe(
      HttpStatus.TOO_MANY_REQUESTS,
    );
    expect(harness.findAuthRecordByEmail).not.toHaveBeenCalled();
    expect(harness.emitEvent).toHaveBeenCalledWith(
      'warn',
      expect.stringContaining('Login rate guard'),
      expect.objectContaining({ errorCode: 'LOGIN_RATE_LIMIT_HIT' }),
    );
  });

  it('still checks credentials one failure below the limit and counts the new failure', async () => {
    const harness = createHarness(DOCUMENTED_MAX_FAILURES - 1);

    const error = await captureLoginError(harness);

    expect(error).toBeInstanceOf(UnauthorizedException);
    expect(harness.findAuthRecordByEmail).toHaveBeenCalledWith(
      LOGIN_INPUT.email,
    );
    expect(harness.incrementCounterWithTtl).toHaveBeenCalledWith(
      expect.stringMatching(/^login_fail:/),
      DOCUMENTED_LOCK_WINDOW_SEC,
    );
    expect(harness.incrementCounterWithTtl).toHaveBeenCalledWith(
      expect.stringMatching(/^login_fail_email:/),
      DOCUMENTED_LOCK_WINDOW_SEC,
    );
  });

  it('blocks login by email across rotating IPs once the account lockout threshold is reached', async () => {
    const harness = createHarness(0, DOCUMENTED_MAX_EMAIL_FAILURES);

    const error = await captureLoginError(harness);

    expect(error).toBeInstanceOf(HttpException);
    expect((error as HttpException).getStatus()).toBe(
      HttpStatus.TOO_MANY_REQUESTS,
    );
    expect(harness.findAuthRecordByEmail).not.toHaveBeenCalled();
  });
});
