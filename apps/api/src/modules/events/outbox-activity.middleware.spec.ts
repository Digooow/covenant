import type { NextFunction, Request, Response } from 'express';
import { OutboxActivityMiddleware } from './outbox-activity.middleware';
import type { OutboxRelayService } from './outbox-relay.service';

describe('OutboxActivityMiddleware', () => {
  const markActivity = jest.fn();
  const relayMock = { markActivity } as unknown as OutboxRelayService;
  const middleware = new OutboxActivityMiddleware(relayMock);
  const next: NextFunction = jest.fn();

  beforeEach(() => jest.clearAllMocks());

  it('wakes the outbox relay on API traffic', () => {
    middleware.use(
      { originalUrl: '/api/v1/auth/login' } as Request,
      {} as Response,
      next,
    );

    expect(markActivity).toHaveBeenCalledTimes(1);
    expect(next).toHaveBeenCalledTimes(1);
  });

  it('ignores health probes so an idle API lets the database sleep', () => {
    middleware.use(
      { originalUrl: '/health/ready' } as Request,
      {} as Response,
      next,
    );

    expect(markActivity).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledTimes(1);
  });
});
