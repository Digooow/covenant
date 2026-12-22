import type { NextFunction, Request, Response } from 'express';
import { AppActivityTracker } from '../../infra/app-activity.tracker';
import { ApiActivityMiddleware } from './api-activity.middleware';

describe('ApiActivityMiddleware', () => {
  const tracker = new AppActivityTracker();
  const markActivity = jest.spyOn(tracker, 'markActivity');
  const middleware = new ApiActivityMiddleware(tracker);
  const next: NextFunction = jest.fn();

  beforeEach(() => jest.clearAllMocks());

  it('marks real API traffic as activity', () => {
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

  it('ignores the sky weather route, which only reads Redis and Open-Meteo', () => {
    middleware.use(
      { originalUrl: '/api/v1/world/weather?lat=-26.3&lon=-48.8' } as Request,
      {} as Response,
      next,
    );

    expect(markActivity).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledTimes(1);
  });
});
