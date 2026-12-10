import { Injectable, NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { OutboxRelayService } from './outbox-relay.service';

const HEALTH_PATH_PREFIX = '/health';

@Injectable()
export class OutboxActivityMiddleware implements NestMiddleware {
  constructor(private readonly relay: OutboxRelayService) {}

  use(req: Request, _res: Response, next: NextFunction): void {
    if (!req.originalUrl.startsWith(HEALTH_PATH_PREFIX)) {
      this.relay.markActivity();
    }
    next();
  }
}
