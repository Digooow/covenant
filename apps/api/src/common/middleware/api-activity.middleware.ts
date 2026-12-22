import { Injectable, NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { AppActivityTracker } from '../../infra/app-activity.tracker';

/**
 * Rotas que nunca tocam o Postgres: sondas `/health` e o clima do céu (só
 * Redis e Open-Meteo, buscado pelo navegador a cada 5 min com o mundo aberto).
 */
const DATABASE_FREE_PATH_PREFIXES = ['/health', '/api/v1/world/weather'];

/**
 * Marca tráfego real da API. Rotas sem banco ficam de fora para que monitores
 * externos e abas paradas não mantenham o Postgres (Neon) acordado.
 */
@Injectable()
export class ApiActivityMiddleware implements NestMiddleware {
  constructor(private readonly activity: AppActivityTracker) {}

  use(req: Request, _res: Response, next: NextFunction): void {
    const path = req.originalUrl;
    if (
      !DATABASE_FREE_PATH_PREFIXES.some((prefix) => path.startsWith(prefix))
    ) {
      this.activity.markActivity();
    }
    next();
  }
}
