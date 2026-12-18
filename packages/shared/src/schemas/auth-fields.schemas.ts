import * as z from 'zod';

export const NormalizedEmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email('E-mail inválido.'));
export const SixDigitOtpSchema = z
  .string()
  .trim()
  .regex(/^\d{6}$/, 'Informe o código numérico de 6 dígitos.');
export const PasswordSchema = z
  .string()
  .min(8, 'A senha deve ter no mínimo 8 caracteres.')
  .max(128, 'A senha deve ter no máximo 128 caracteres.');
