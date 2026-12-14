import * as z from 'zod';
import { AccountRoleSchema } from './rbac.schemas';

const NormalizedEmailSchema = z.string().trim().toLowerCase().pipe(z.email('E-mail inválido.'));
const SixDigitOtpSchema = z
  .string()
  .trim()
  .regex(/^\d{6}$/, 'Informe o código numérico de 6 dígitos.');
const PasswordSchema = z
  .string()
  .min(8, 'A senha deve ter no mínimo 8 caracteres.')
  .max(128, 'A senha deve ter no máximo 128 caracteres.');

export const SessionAuthStateSchema = z.enum(['MFA_PENDING', 'AUTHENTICATED']);
export type SessionAuthState = z.infer<typeof SessionAuthStateSchema>;

export const MfaMethodSchema = z.enum(['totp', 'backup_code', 'passkey']);
export type MfaMethod = z.infer<typeof MfaMethodSchema>;

export const RegisterAccountSchema = z
  .object({
    username: z
      .string()
      .trim()
      .min(3, 'Nome de jogador deve ter ao menos 3 caracteres.')
      .max(24, 'Nome de jogador deve ter no máximo 24 caracteres.')
      .regex(
        /^[a-zA-Z0-9 _-]+$/,
        'Nome de jogador: use apenas letras sem acento, números, espaços simples, "_" ou "-".',
      )
      .refine(
        (value) => !value.includes('  '),
        'Nome de jogador: evite espaços duplos consecutivos.',
      ),
    email: NormalizedEmailSchema,
    password: PasswordSchema,
  })
  .strict();

export type RegisterAccountInput = z.infer<typeof RegisterAccountSchema>;

export const LoginAccountSchema = z
  .object({
    email: NormalizedEmailSchema,
    password: z.string().min(1, 'Informe a senha.').max(128),
  })
  .strict();

export type LoginAccountInput = z.infer<typeof LoginAccountSchema>;

export const VerifyEmailOtpSchema = z
  .object({
    email: NormalizedEmailSchema,
    code: SixDigitOtpSchema,
  })
  .strict();

export type VerifyEmailOtpInput = z.infer<typeof VerifyEmailOtpSchema>;

export const ResendEmailOtpSchema = z
  .object({
    email: NormalizedEmailSchema,
  })
  .strict();

export type ResendEmailOtpInput = z.infer<typeof ResendEmailOtpSchema>;

export const ForgotPasswordSchema = z
  .object({
    email: NormalizedEmailSchema,
  })
  .strict();

export type ForgotPasswordInput = z.infer<typeof ForgotPasswordSchema>;

export const ResetPasswordOtpSchema = z
  .object({
    email: NormalizedEmailSchema,
    code: SixDigitOtpSchema,
    newPassword: PasswordSchema,
  })
  .strict();

export type ResetPasswordOtpInput = z.infer<typeof ResetPasswordOtpSchema>;

export const AccountProfileSchema = z.object({
  id: z.uuid(),
  username: z.string().min(3).max(32),
  email: z.email(),
  emailVerifiedAt: z.iso.datetime().nullable(),
  mfaEnabled: z.boolean(),
  hasPassword: z.boolean(),
  role: AccountRoleSchema.default('PLAYER'),
  lastMapId: z.string().min(1),
  lastX: z.number().int(),
  lastY: z.number().int(),
  createdAt: z.iso.datetime(),
});

export type AccountProfile = z.infer<typeof AccountProfileSchema>;

export const AuthSessionResponseSchema = z.object({
  authenticated: z.literal(true),
  sessionState: SessionAuthStateSchema,
  mfaMethods: z.array(MfaMethodSchema),
  expiresInSec: z.number().int().positive(),
  account: AccountProfileSchema,
});

export type AuthSessionResponse = z.infer<typeof AuthSessionResponseSchema>;

export const GuestSessionBootstrapSchema = z.object({
  authenticated: z.literal(false),
  canRefresh: z.boolean(),
});

export const SessionBootstrapResponseSchema = z.discriminatedUnion('authenticated', [
  AuthSessionResponseSchema,
  GuestSessionBootstrapSchema,
]);

export type SessionBootstrapResponse = z.infer<typeof SessionBootstrapResponseSchema>;

export const GenericMessageResponseSchema = z.object({
  message: z.string().min(1),
});

export type GenericMessageResponse = z.infer<typeof GenericMessageResponseSchema>;

export const TotpCodeInputSchema = z
  .object({
    code: SixDigitOtpSchema,
  })
  .strict();

export type TotpCodeInput = z.infer<typeof TotpCodeInputSchema>;

export const TotpSetupResponseSchema = z.object({
  secretBase32: z.string().min(16),
  otpauthUri: z.string().startsWith('otpauth://totp/'),
  qrDataUrl: z.string().startsWith('data:image/png;base64,'),
});

export type TotpSetupResponse = z.infer<typeof TotpSetupResponseSchema>;

export const TotpEnableResponseSchema = z.object({
  message: z.string().min(1),
  backupCodes: z.array(z.string().min(8)).length(8),
});

export type TotpEnableResponse = z.infer<typeof TotpEnableResponseSchema>;

export const MfaChallengeVerifySchema = z.discriminatedUnion('method', [
  z
    .object({
      method: z.literal('totp'),
      code: SixDigitOtpSchema,
    })
    .strict(),
  z
    .object({
      method: z.literal('backup_code'),
      code: z.string().trim().min(8, 'Código de backup inválido.').max(16),
    })
    .strict(),
]);

export type MfaChallengeVerifyInput = z.infer<typeof MfaChallengeVerifySchema>;

export const DisableTotpSchema = z
  .object({
    currentPassword: z.string().min(1).max(128).optional(),
    code: z
      .string()
      .trim()
      .min(6, 'Informe o código TOTP de 6 dígitos ou um código de backup.')
      .max(16),
  })
  .strict();

export type DisableTotpInput = z.infer<typeof DisableTotpSchema>;

export const PasskeySummarySchema = z.object({
  id: z.uuid(),
  label: z.string().min(1).max(80),
  deviceType: z.string().min(1).max(32),
  backedUp: z.boolean(),
  createdAt: z.iso.datetime(),
  lastUsedAt: z.iso.datetime().nullable(),
});

export type PasskeySummary = z.infer<typeof PasskeySummarySchema>;

export const SecurityOverviewResponseSchema = z.object({
  providers: z.object({
    googleEnabled: z.boolean(),
    googleLinked: z.boolean(),
    googleEmail: z.email().nullable(),
    webauthnEnabled: z.boolean(),
  }),
  mfaEnabled: z.boolean(),
  passkeys: z.array(PasskeySummarySchema),
});

export type SecurityOverviewResponse = z.infer<typeof SecurityOverviewResponseSchema>;

export const PasskeyRegisterVerifySchema = z
  .object({
    label: z.string().trim().min(1).max(60).optional(),
    response: z.record(z.string(), z.unknown()),
  })
  .strict();

export type PasskeyRegisterVerifyInput = z.infer<typeof PasskeyRegisterVerifySchema>;

export const PasskeyLoginOptionsSchema = z
  .object({
    email: NormalizedEmailSchema.optional(),
  })
  .strict();

export type PasskeyLoginOptionsInput = z.infer<typeof PasskeyLoginOptionsSchema>;

export const PasskeyLoginVerifySchema = z
  .object({
    challengeToken: z.string().min(16).max(256),
    response: z.record(z.string(), z.unknown()),
  })
  .strict();

export type PasskeyLoginVerifyInput = z.infer<typeof PasskeyLoginVerifySchema>;

export const AuthProvidersSchema = z.object({
  googleEnabled: z.boolean(),
  webauthnEnabled: z.boolean(),
});

export type AuthProviders = z.infer<typeof AuthProvidersSchema>;

export const PasskeyChallengeObjectSchema = z
  .record(z.string(), z.unknown())
  .refine((val) => typeof val['challenge'] === 'string', {
    message: 'Invalid WebAuthn challenge payload.',
  });

export const PasskeyAuthOptionsEnvelopeSchema = z.object({
  challengeToken: z.string().min(16),
  options: PasskeyChallengeObjectSchema,
});

export const PRIVACY_CONSENT_VERSION = 1 as const;

export const PrivacyConsentSchema = z.object({
  version: z.literal(PRIVACY_CONSENT_VERSION),
  essential: z.literal(true),
  functionalPreferences: z.boolean(),
  optionalTelemetry: z.boolean(),
  aiAssistantOptIn: z.boolean().optional().default(false),
  updatedAt: z.iso.datetime(),
});

export type PrivacyConsent = z.infer<typeof PrivacyConsentSchema>;

export const ActiveSessionFamilySchema = z.object({
  familyId: z.uuid(),
  createdAt: z.iso.datetime(),
  expiresAt: z.iso.datetime(),
  isCurrent: z.boolean(),
});

export type ActiveSessionFamily = z.infer<typeof ActiveSessionFamilySchema>;

export const ActiveSessionsResponseSchema = z.object({
  sessions: z.array(ActiveSessionFamilySchema),
});

export type ActiveSessionsResponse = z.infer<typeof ActiveSessionsResponseSchema>;

export const RevokeOtherSessionsResponseSchema = z.object({
  revokedCount: z.number().int().nonnegative(),
  message: z.string().min(1),
});

export type RevokeOtherSessionsResponse = z.infer<typeof RevokeOtherSessionsResponseSchema>;

export const AccountCharacterExportSummarySchema = z.object({
  id: z.uuid(),
  name: z.string().min(1).max(24),
  originKey: z.string().min(1).max(32),
  level: z.number().int().positive(),
  createdAt: z.iso.datetime(),
});

export const AccountBookExportSummarySchema = z.object({
  id: z.uuid(),
  title: z.string().min(1),
  status: z.string().min(1),
  createdAt: z.iso.datetime(),
});

export const AccountDevkitThreadExportSummarySchema = z.object({
  id: z.uuid(),
  title: z.string().min(1),
  status: z.string().min(1),
  createdAt: z.iso.datetime(),
});

export const AccountDataExportSchema = z.object({
  exportedAt: z.iso.datetime(),
  account: AccountProfileSchema,
  oauthProviders: z.array(
    z.object({
      provider: z.string().min(1),
      email: z.email(),
      linkedAt: z.iso.datetime(),
    }),
  ),
  passkeys: z.array(PasskeySummarySchema),
  characters: z.array(AccountCharacterExportSummarySchema),
  books: z.array(AccountBookExportSummarySchema).optional().default([]),
  devkitThreads: z.array(AccountDevkitThreadExportSummarySchema).optional().default([]),
});

export type AccountDataExport = z.infer<typeof AccountDataExportSchema>;

export const SAFE_INTERNAL_ROUTE_PATTERN = /^\/(?:[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*)?$/;

export const GoogleOAuthStartQuerySchema = z.object({
  returnTo: z
    .string()
    .trim()
    .max(128)
    .regex(SAFE_INTERNAL_ROUTE_PATTERN, 'Rota de retorno OAuth inválida.')
    .optional(),
});

export type GoogleOAuthStartQuery = z.infer<typeof GoogleOAuthStartQuerySchema>;

export const GoogleOAuthCallbackQuerySchema = z.object({
  code: z.string().trim().min(1).max(2048).optional(),
  state: z
    .string()
    .trim()
    .min(1)
    .max(256)
    .regex(/^[A-Za-z0-9_-]+$/, 'Parâmetro state OAuth inválido.')
    .optional(),
  error: z.string().trim().min(1).max(128).optional(),
  error_description: z.string().trim().max(512).optional(),
});

export type GoogleOAuthCallbackQuery = z.infer<typeof GoogleOAuthCallbackQuerySchema>;

export const PasskeyIdParamSchema = z.uuid('Identificador de Passkey inválido.');
