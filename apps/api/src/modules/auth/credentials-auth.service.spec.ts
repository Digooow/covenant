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
import { ARGON2_TEST_TIMEOUT_MS } from '../../testing/argon2-test-timeout';

jest.setTimeout(ARGON2_TEST_TIMEOUT_MS);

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
  const emitEvent = jest.fn();
  // Contador atômico em memória: cada INCR devolve o valor já somado, como o
  // script Lua do RedisService.
  const counters = new Map<string, number>();
  const incrementCounterWithTtl = jest.fn((key: string) => {
    const seeded = key.startsWith('login_fail_email:')
      ? storedEmailFailures
      : storedFailures;
    const next = (counters.get(key) ?? seeded) + 1;
    counters.set(key, next);
    return Promise.resolve(next);
  });
  const redis = {
    getString: jest.fn().mockResolvedValue(null),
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

  it('reserves the attempt before verifying, so a parallel burst cannot pass the limit', async () => {
    const harness = createHarness(0);
    const burst = DOCUMENTED_MAX_FAILURES + 4;

    const errors = await Promise.all(
      Array.from({ length: burst }, () => captureLoginError(harness)),
    );

    const throttled = errors.filter(
      (error) =>
        error instanceof HttpException &&
        error.getStatus() === Number(HttpStatus.TOO_MANY_REQUESTS),
    );
    expect(harness.findAuthRecordByEmail).toHaveBeenCalledTimes(
      DOCUMENTED_MAX_FAILURES,
    );
    expect(throttled).toHaveLength(burst - DOCUMENTED_MAX_FAILURES);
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
