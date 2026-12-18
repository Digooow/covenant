import * as z from 'zod';
import { NormalizedEmailSchema, PasswordSchema, SixDigitOtpSchema } from './auth-fields.schemas';
import { AccountRoleSchema } from './rbac.schemas';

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
