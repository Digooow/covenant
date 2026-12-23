import { createHash, timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

/**
 * Cabeçalho que o proxy do Cloudflare Pages (`apps/web/cloudflare/api-proxy.ts`)
 * manda para a origem. Mesmo nome dos dois lados.
 */
export const ORIGIN_SECRET_HEADER = 'x-covenant-origin-secret';

/** Sondas da Azure batem direto na origem, sem passar pelo Cloudflare. */
const ORIGIN_LOCK_EXEMPT_PATHS = new Set(['/health/live', '/health/ready']);

function digest(value: string): Buffer {
  return createHash('sha256').update(value).digest();
}

/** Compara em tempo constante; segredo vazio desliga a trava. */
export function hasValidOriginSecret(
  received: string | readonly string[] | undefined,
  expected: string,
): boolean {
  if (!expected) {
    return true;
  }
  const value = typeof received === 'string' ? received : received?.[0];
  if (typeof value !== 'string' || value.length === 0) {
    return false;
  }
  return timingSafeEqual(digest(value), digest(expected));
}

/**
 * Recusa pedidos HTTP que não vieram pelo proxy do Cloudflare: sem isso a
 * origem da Azure responde direto e aceita `X-Forwarded-For` forjado, que
 * fura o limite por IP.
 */
export function createOriginLockMiddleware(expected: string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (
      !expected ||
      ORIGIN_LOCK_EXEMPT_PATHS.has(req.path) ||
      hasValidOriginSecret(req.headers[ORIGIN_SECRET_HEADER], expected)
    ) {
      next();
      return;
    }
    res.status(403).json({
      statusCode: 403,
      message: 'Acesso direto à origem não é permitido.',
    });
  };
}
