import './instrumentation';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { configureApiApp } from './app.setup';
import { StructuredLoggerService } from './common/telemetry/structured-logger.service';
import { useRedisIoAdapterWhenEnabled } from './infra/redis-io.adapter';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, {
    bufferLogs: true,
    bodyParser: false,
  });
  const logger = app.get(StructuredLoggerService);
  app.useLogger(logger);

  const { port } = configureApiApp(app);
  if (await useRedisIoAdapterWhenEnabled(app)) {
    logger.emitEvent('info', 'socket.io usando o adaptador Redis', {
      context: 'Bootstrap',
    });
  }
  await app.listen(port, '0.0.0.0');
  logger.emitEvent(
    'info',
    `covenant-api listening on http://127.0.0.1:${port}`,
    {
      context: 'Bootstrap',
    },
  );
}

void bootstrap();
