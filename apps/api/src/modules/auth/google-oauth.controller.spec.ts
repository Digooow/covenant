import type { Response } from 'express';
import type { RequestWithTrace } from '../../common/middleware/correlation.middleware';
import type { StructuredLoggerService } from '../../common/telemetry/structured-logger.service';
import { GoogleOAuthController } from './google-oauth.controller';
import type { GoogleOAuthService } from './google-oauth.service';
import type { SessionService } from './session.service';

function createHarness(handleCallback: jest.Mock): {
  readonly controller: GoogleOAuthController;
  readonly res: { redirect: jest.Mock; clearCookie: jest.Mock };
  readonly logger: { warn: jest.Mock };
} {
  const googleOAuth = {
    handleCallback,
    buildFrontendErrorRedirect: jest.fn(
      (code: string) => `https://app.test/login?error=${code}`,
    ),
  } as unknown as GoogleOAuthService;
  const sessionService = {
    getCookieNames: () => ({
      oauthBindCookieName: 'oauth_bind',
      sameSite: 'lax',
      domain: undefined,
    }),
  } as unknown as SessionService;
  const logger = { warn: jest.fn() };
  const controller = new GoogleOAuthController(
    googleOAuth,
    sessionService,
    logger as unknown as StructuredLoggerService,
  );
  return {
    controller,
    res: { redirect: jest.fn(), clearCookie: jest.fn() },
    logger,
  };
}

describe('GoogleOAuthController callback', () => {
  it('logs the failure with the trace id and sends the user to the error page', async () => {
    const { controller, res, logger } = createHarness(
      jest.fn().mockRejectedValue(new Error('state expirado')),
    );
    const req = {
      cookies: {},
      traceId: 'trace-42',
    } as unknown as RequestWithTrace;

    await controller.handleGoogleCallback(
      { code: 'code-1', state: 'state-1' },
      req,
      res as unknown as Response,
    );

    const [entry, context] = logger.warn.mock.calls[0] as [
      { traceId: string; reason: string },
      string,
    ];
    expect(entry.traceId).toBe('trace-42');
    expect(entry.reason).toContain('state expirado');
    expect(context).toBe('GoogleOAuthController');
    expect(res.redirect).toHaveBeenCalledWith(
      'https://app.test/login?error=google_auth_failed',
    );
  });
});
