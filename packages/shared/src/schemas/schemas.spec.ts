import { describe, expect, it } from 'vitest';
import { PLATFORM_MODULES } from '../constants/platform.constants';
import {
  AccountDataExportSchema,
  ActiveSessionsResponseSchema,
  PRIVACY_CONSENT_VERSION,
  PrivacyConsentSchema,
  RevokeOtherSessionsResponseSchema,
} from './account-privacy.schemas';
import {
  DisableTotpSchema,
  MfaChallengeVerifySchema,
  TotpEnableResponseSchema,
} from './auth-mfa.schemas';
import {
  AuthSessionResponseSchema,
  GoogleOAuthCallbackQuerySchema,
  GoogleOAuthStartQuerySchema,
  LoginAccountSchema,
  PasskeyIdParamSchema,
  RegisterAccountSchema,
  ResetPasswordOtpSchema,
  SessionBootstrapResponseSchema,
  VerifyEmailOtpSchema,
} from './auth.schemas';
import {
  EmailNotificationEventSchema,
  KAFKA_TOPICS,
  WorldTickerEventSchema,
} from './events.schemas';
import { ReadinessResponseSchema, SystemBootstrapSchema } from './health.schemas';
import {
  ClientErrorReportSchema,
  ClientRumBatchSchema,
  TelemetryIngestAckSchema,
} from './telemetry.schemas';

describe('shared schemas boundary validation', () => {
  it('validates account registration, login, and Kafka ticker events', () => {
    const reg = RegisterAccountSchema.safeParse({
      username: 'Kael_Vance',
      email: 'KAEL@EXAMPLE.COM ',
      password: 'Arka!@#2026$%^&*()-_=+[]{}|;:,<>?/~',
    });
    expect(reg.success).toBe(true);
    if (reg.success) {
      expect(reg.data.email).toBe('kael@example.com');
    }

    const spacedUsername = RegisterAccountSchema.safeParse({
      username: '  Arka Exorzi  ',
      email: 'arka@example.com',
      password: 'Arka!@#2026$%^&*()-_=+',
    });
    expect(spacedUsername.success).toBe(true);
    if (spacedUsername.success) {
      expect(spacedUsername.data.username).toBe('Arka Exorzi');
    }

    for (const invalidName of ['Arka  Exorzi', '   ', 'Arka@Exorzi']) {
      const invalidUser = RegisterAccountSchema.safeParse({
        username: invalidName,
        email: 'arka@example.com',
        password: 'Arka!@#2026$%^&*()-_=+',
      });
      expect(invalidUser.success).toBe(false);
      if (!invalidUser.success) {
        expect(invalidUser.error.issues[0]?.path[0]).toBe('username');
        expect(invalidUser.error.issues[0]?.message).toContain('Nome de jogador');
      }
    }

    const badPass = RegisterAccountSchema.safeParse({
      username: 'a',
      email: 'bad',
      password: '123',
    });
    expect(badPass.success).toBe(false);

    expect(
      LoginAccountSchema.safeParse({ email: 'kael@example.com', password: 'secret' }).success,
    ).toBe(true);

    expect(
      WorldTickerEventSchema.safeParse({
        eventId: '550e8400-e29b-41d4-a716-446655440000',
        eventType: 'character.created',
        accountId: '550e8400-e29b-41d4-a716-446655440001',
        username: 'Kael_Vance',
        summary: 'Kael_Vance criou o personagem Aria em Covenant.',
        occurredAt: new Date().toISOString(),
        traceId: null,
      }).success,
    ).toBe(true);
    expect(KAFKA_TOPICS.WORLD_EVENTS).toBe('covenant.world.events.v1');
    expect(KAFKA_TOPICS.NOTIFICATIONS_EMAIL).toBe('covenant.notifications.email.v1');

    expect(
      VerifyEmailOtpSchema.safeParse({ email: 'KAEL@EXAMPLE.COM ', code: '123456' }).success,
    ).toBe(true);
    expect(
      VerifyEmailOtpSchema.safeParse({ email: 'kael@example.com', code: '12ab56' }).success,
    ).toBe(false);
    expect(
      ResetPasswordOtpSchema.safeParse({
        email: 'kael@example.com',
        code: '654321',
        newPassword: 'new-strong-password',
      }).success,
    ).toBe(true);

    const sessionRes = AuthSessionResponseSchema.safeParse({
      authenticated: true,
      sessionState: 'MFA_PENDING',
      mfaMethods: ['totp', 'backup_code'],
      expiresInSec: 900,
      account: {
        id: '550e8400-e29b-41d4-a716-446655440001',
        username: 'Kael_Vance',
        email: 'kael@example.com',
        emailVerifiedAt: null,
        mfaEnabled: true,
        hasPassword: true,
        lastMapId: 'covenant-haven',
        lastX: 400,
        lastY: 320,
        createdAt: new Date().toISOString(),
      },
    });
    expect(sessionRes.success).toBe(true);

    expect(
      SessionBootstrapResponseSchema.safeParse({ authenticated: false, canRefresh: false }).success,
    ).toBe(true);

    expect(
      EmailNotificationEventSchema.safeParse({
        eventId: '550e8400-e29b-41d4-a716-446655440002',
        template: 'email_verification_otp',
        toEmail: 'kael@example.com',
        username: 'Kael_Vance',
        subject: 'Seu código de verificação Covenant',
        otpCode: '123456',
        requestedAt: new Date().toISOString(),
        traceId: null,
      }).success,
    ).toBe(true);

    expect(MfaChallengeVerifySchema.safeParse({ method: 'totp', code: '123456' }).success).toBe(
      true,
    );
    expect(
      MfaChallengeVerifySchema.safeParse({ method: 'backup_code', code: 'ABCD-EFGH' }).success,
    ).toBe(true);
    expect(DisableTotpSchema.safeParse({}).success).toBe(false);
    expect(DisableTotpSchema.safeParse({ currentPassword: 'OnlyPassword1!' }).success).toBe(false);
    expect(DisableTotpSchema.safeParse({ code: '123456' }).success).toBe(true);
    expect(
      TotpEnableResponseSchema.safeParse({
        message: '2FA ativado',
        backupCodes: [
          'A1B2-C3D4',
          'E5F6-G7H8',
          'J1K2-M3N4',
          'P5Q6-R7S8',
          'T1U2-V3W4',
          'X5Y6-Z7A8',
          'B1C2-D3E4',
          'F5G6-H7J8',
        ],
      }).success,
    ).toBe(true);

    expect(
      PrivacyConsentSchema.safeParse({
        version: PRIVACY_CONSENT_VERSION,
        essential: true,
        functionalPreferences: true,
        optionalTelemetry: false,
        updatedAt: new Date().toISOString(),
      }).success,
    ).toBe(true);

    expect(
      PrivacyConsentSchema.safeParse({
        version: PRIVACY_CONSENT_VERSION,
        essential: false,
        functionalPreferences: true,
        optionalTelemetry: false,
        updatedAt: new Date().toISOString(),
      }).success,
    ).toBe(false);

    expect(
      ActiveSessionsResponseSchema.safeParse({
        sessions: [
          {
            familyId: '550e8400-e29b-41d4-a716-446655440099',
            createdAt: new Date().toISOString(),
            expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
            isCurrent: true,
          },
        ],
      }).success,
    ).toBe(true);

    expect(
      RevokeOtherSessionsResponseSchema.safeParse({
        revokedCount: 2,
        message: 'Outras sessões encerradas.',
      }).success,
    ).toBe(true);

    expect(
      AccountDataExportSchema.safeParse({
        exportedAt: new Date().toISOString(),
        account: {
          id: '550e8400-e29b-41d4-a716-446655440001',
          username: 'Kael_Vance',
          email: 'kael@example.com',
          emailVerifiedAt: null,
          mfaEnabled: false,
          hasPassword: true,
          lastMapId: 'covenant-haven',
          lastX: 400,
          lastY: 320,
          createdAt: new Date().toISOString(),
        },
        oauthProviders: [
          {
            provider: 'google',
            email: 'kael@example.com',
            linkedAt: new Date().toISOString(),
          },
        ],
        passkeys: [],
        characters: [],
      }).success,
    ).toBe(true);
  });

  it('validates readiness and bootstrap contracts', () => {
    const ready = ReadinessResponseSchema.safeParse({
      status: 'ok',
      service: 'covenant-api',
      timestamp: new Date().toISOString(),
      uptimeSec: 1.5,
      dependencies: {
        postgres: { status: 'up', latencyMs: 3 },
        redis: { status: 'up', latencyMs: 1 },
        kafka: { status: 'up', latencyMs: 12 },
        s3: { status: 'up', latencyMs: 5 },
      },
    });
    expect(ready.success).toBe(true);

    const bootstrap = SystemBootstrapSchema.safeParse({
      service: 'covenant-api',
      phase: 'phase-1',
      timestamp: new Date().toISOString(),
      modules: [...PLATFORM_MODULES],
    });
    expect(bootstrap.success).toBe(true);
  });

  it('validates GoogleOAuthCallbackQuerySchema and PasskeyIdParamSchema boundaries', () => {
    const callbackParsed = GoogleOAuthCallbackQuerySchema.parse({
      code: '4/0A-valid',
      state: 'abc_123-XYZ',
      scope: 'openid email',
      authuser: '0',
      prompt: 'consent',
    });
    expect(callbackParsed).toEqual({ code: '4/0A-valid', state: 'abc_123-XYZ' });

    expect(GoogleOAuthCallbackQuerySchema.parse({})).toEqual({});

    for (const invalidQuery of [
      { code: '' },
      { code: 'a'.repeat(2049) },
      { code: ['a', 'b'] },
      { state: 'invalid!state' },
      { state: '../etc' },
      { error: '' },
    ]) {
      expect(GoogleOAuthCallbackQuerySchema.safeParse(invalidQuery).success).toBe(false);
    }

    expect(GoogleOAuthStartQuerySchema.parse({})).toEqual({});
    expect(GoogleOAuthStartQuerySchema.parse({ returnTo: '/inicio' })).toEqual({
      returnTo: '/inicio',
    });
    expect(GoogleOAuthStartQuerySchema.parse({ returnTo: '/mundo/explorar' })).toEqual({
      returnTo: '/mundo/explorar',
    });
    for (const badReturn of [
      '//evil.com',
      '/inicio?x=1',
      '/..',
      'https://covenant.dev',
      'inicio',
    ]) {
      expect(GoogleOAuthStartQuerySchema.safeParse({ returnTo: badReturn }).success).toBe(false);
    }

    expect(PasskeyIdParamSchema.parse('550e8400-e29b-41d4-a716-446655440055')).toBe(
      '550e8400-e29b-41d4-a716-446655440055',
    );
    for (const invalidId of ['not-a-uuid', '', '123']) {
      expect(PasskeyIdParamSchema.safeParse(invalidId).success).toBe(false);
    }
  });

  it('validates ClientRumBatchSchema, ClientErrorReportSchema, and TelemetryIngestAckSchema', () => {
    const validRum = ClientRumBatchSchema.safeParse({
      samples: [
        { name: 'LCP', value: 1240.5, route: '/personagem', tier: 'ULTRA' },
        { name: 'CLS', value: 0.01, route: '/', tier: 'BALANCED' },
      ],
      traceId: 'a'.repeat(32),
    });
    expect(validRum.success).toBe(true);

    expect(
      ClientRumBatchSchema.safeParse({
        samples: [{ name: 'LCP', value: -1, route: 'no-slash', tier: 'LITE' }],
      }).success,
    ).toBe(false);

    const validErr = ClientErrorReportSchema.safeParse({
      message: 'TypeError: Cannot read properties of undefined',
      name: 'TypeError',
      route: '/personagem',
      tier: 'ULTRA',
      traceId: 'b'.repeat(32),
    });
    expect(validErr.success).toBe(true);

    expect(
      TelemetryIngestAckSchema.safeParse({
        accepted: true,
        count: 2,
        correlationId: 'c'.repeat(32),
      }).success,
    ).toBe(true);
  });
});
