import { Controller, Get, HttpStatus, Res } from '@nestjs/common';
import {
  LivenessResponseSchema,
  ReadinessResponseSchema,
  type LivenessResponse,
  type ReadinessResponse,
} from '@covenant/shared';
import type { Response } from 'express';
import { Public } from '../../common/decorators/public.decorator';
import { InfraProbesService } from '../../infra/infra-probes.service';
import {
  ReadinessCache,
  areCriticalDependenciesUp,
} from './readiness-cache.util';

@Public()
@Controller('health')
export class HealthController {
  private readonly readiness: ReadinessCache;

  constructor(private readonly probes: InfraProbesService) {
    this.readiness = new ReadinessCache(() => this.probes.checkAll());
  }

  @Get('live')
  getLiveness(): LivenessResponse {
    return LivenessResponseSchema.parse({
      status: 'ok',
      service: 'covenant-api',
      timestamp: new Date().toISOString(),
      uptimeSec: Math.round(process.uptime() * 100) / 100,
    });
  }

  @Get('ready')
  async getReadiness(
    @Res({ passthrough: true }) res: Response,
  ): Promise<ReadinessResponse> {
    const dependencies = await this.readiness.get();
    const allUp =
      dependencies.postgres.status === 'up' &&
      dependencies.redis.status === 'up' &&
      dependencies.kafka.status === 'up' &&
      dependencies.s3.status === 'up';
    const criticalUp = areCriticalDependenciesUp(dependencies);

    const payload = ReadinessResponseSchema.parse({
      status: allUp ? 'ok' : 'degraded',
      service: 'covenant-api',
      timestamp: new Date().toISOString(),
      uptimeSec: Math.round(process.uptime() * 100) / 100,
      dependencies,
    });

    res.status(criticalUp ? HttpStatus.OK : HttpStatus.SERVICE_UNAVAILABLE);
    return payload;
  }
}
