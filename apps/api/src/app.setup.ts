import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { BOOK_JSON_BODY_LIMIT } from '@covenant/shared';
import cookieParser from 'cookie-parser';
import express, {
  type NextFunction,
  type Request,
  type Response,
} from 'express';
import helmet from 'helmet';
import { GlobalExceptionFilter } from './common/filters/global-exception.filter';
import { StructuredLoggerService } from './common/telemetry/structured-logger.service';
import {
  TELEMETRY_METRICS_PORT,
  type TelemetryMetricsPort,
} from './common/telemetry/telemetry.port';
import { createOriginLockMiddleware } from './common/security/origin-lock.util';
import type { ApiEnvConfig } from './config/env.schema';

export function configureApiApp(app: INestApplication): {
  readonly port: number;
  readonly logger: StructuredLoggerService;
} {
  const logger = app.get(StructuredLoggerService);
  const config = app.get<ConfigService<ApiEnvConfig, true>>(ConfigService);

  const trustProxy = config.get('TRUST_PROXY', { infer: true });
  if (trustProxy > 0) {
    const expressApp = app.getHttpAdapter().getInstance() as {
      set?: (setting: string, val: unknown) => void;
    };
    expressApp.set?.('trust proxy', trustProxy);
  }

  const allowedOrigins = config
    .get('CORS_ORIGINS', { infer: true })
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'none'"],
          frameAncestors: ["'none'"],
          baseUri: ["'none'"],
        },
      },
      crossOriginResourcePolicy: { policy: 'same-site' },
    }),
  );

  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader(
      'Permissions-Policy',
      'camera=(), microphone=(), geolocation=(), payment=()',
    );
    next();
  });

  app.use(
    createOriginLockMiddleware(
      config.get('ORIGIN_SHARED_SECRET', { infer: true }),
    ),
  );
  app.use('/api/v1/books', express.json({ limit: BOOK_JSON_BODY_LIMIT }));
  app.use(express.json({ limit: '64kb' }));
  app.use(cookieParser());
  app.enableCors({
    origin: allowedOrigins,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  });
  app.setGlobalPrefix('api/v1', {
    exclude: ['health/live', 'health/ready'],
  });
  const telemetry = app.get<TelemetryMetricsPort>(TELEMETRY_METRICS_PORT, {
    strict: false,
  });
  app.useGlobalFilters(new GlobalExceptionFilter(logger, telemetry));
  app.enableShutdownHooks();

  return {
    port: config.get('API_PORT', { infer: true }),
    logger,
  };
}
