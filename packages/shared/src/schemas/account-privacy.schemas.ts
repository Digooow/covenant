import * as z from 'zod';
import { SixDigitOtpSchema } from './auth-fields.schemas';
import { AccountProfileSchema } from './auth.schemas';
import { PasskeySummarySchema } from './auth-mfa.schemas';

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
  attributes: z.record(z.string(), z.unknown()).nullable().optional(),
  skills: z.array(z.record(z.string(), z.unknown())).optional().default([]),
  inventoryItems: z.array(z.record(z.string(), z.unknown())).optional().default([]),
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
  messages: z.unknown().optional(),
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

/** Tamanho máximo aceito para o nome de jogador digitado na confirmação. */
const DELETE_CONFIRM_USERNAME_MAX = 32;
/** Mesmo teto de senha aceito no login. */
const DELETE_PASSWORD_MAX = 128;

/**
 * Corpo de `DELETE /auth/me`: o nome de jogador confirma a intenção e a senha
 * (ou o código TOTP, para contas sem senha) prova que quem pede é o dono.
 */
export const DeleteAccountSchema = z
  .object({
    confirmUsername: z
      .string()
      .trim()
      .min(1, 'Digite seu nome de jogador para confirmar a exclusão.')
      .max(DELETE_CONFIRM_USERNAME_MAX),
    password: z.string().min(1).max(DELETE_PASSWORD_MAX).optional(),
    totpCode: SixDigitOtpSchema.optional(),
  })
  .strict();

export type DeleteAccountInput = z.infer<typeof DeleteAccountSchema>;
