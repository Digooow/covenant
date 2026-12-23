import type { NextFunction, Request, Response } from 'express';
import {
  ORIGIN_SECRET_HEADER,
  createOriginLockMiddleware,
  hasValidOriginSecret,
} from './origin-lock.util';

const SECRET = 'segredo-compartilhado-com-o-cloudflare-0123456789';

function run(path: string, header?: string) {
  const status = jest.fn().mockReturnThis();
  const json = jest.fn();
  const next: NextFunction = jest.fn();
  const req = {
    path,
    headers: header ? { [ORIGIN_SECRET_HEADER]: header } : {},
  } as unknown as Request;
  createOriginLockMiddleware(SECRET)(
    req,
    { status, json } as unknown as Response,
    next,
  );
  return { status, next };
}

describe('Trava da origem (origin-lock)', () => {
  it('deixa passar só quem traz o segredo do proxy', () => {
    expect(run('/api/v1/books', SECRET).next).toHaveBeenCalled();

    const denied = run('/api/v1/books', 'chute');
    expect(denied.next).not.toHaveBeenCalled();
    expect(denied.status).toHaveBeenCalledWith(403);

    expect(run('/api/v1/books').status).toHaveBeenCalledWith(403);
  });

  it('libera as sondas de saúde da Azure', () => {
    expect(run('/health/live').next).toHaveBeenCalled();
    expect(run('/health/ready').next).toHaveBeenCalled();
  });

  it('fica desligada sem segredo configurado', () => {
    expect(hasValidOriginSecret(undefined, '')).toBe(true);
    expect(hasValidOriginSecret(['x'], SECRET)).toBe(false);
    expect(hasValidOriginSecret([SECRET], SECRET)).toBe(true);
  });
});
