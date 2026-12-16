import { Injectable, NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { AppActivityTracker } from '../../infra/app-activity.tracker';

const HEALTH_PATH_PREFIX = '/health';

/**
 * Marca tráfego real da API. Sondas `/health` ficam de fora para que monitores
 * externos não mantenham o Postgres (Neon) acordado sem jogadores.
 */
@Injectable()
export class ApiActivityMiddleware implements NestMiddleware {
  constructor(private readonly activity: AppActivityTracker) {}

  use(req: Request, _res: Response, next: NextFunction): void {
    if (!req.originalUrl.startsWith(HEALTH_PATH_PREFIX)) {
      this.activity.markActivity();
    }
    next();
  }
}
