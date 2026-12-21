import { Controller, Get } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  PLATFORM_MODULES,
  SystemBootstrapSchema,
  type SystemBootstrap,
} from '@covenant/shared';
import { Public } from '../../common/decorators/public.decorator';
import type { ApiEnvConfig } from '../../config/env.schema';

const DEFAULT_PHASE: SystemBootstrap['phase'] = 'phase-2';

@Public()
@Controller('system')
export class SystemController {
  constructor(private readonly config: ConfigService<ApiEnvConfig, true>) {}

  @Get('bootstrap')
  getBootstrap(): SystemBootstrap {
    const parsedPhase = SystemBootstrapSchema.shape.phase.safeParse(
      this.config.get('COVENANT_PHASE', { infer: true }).trim(),
    );

    return SystemBootstrapSchema.parse({
      service: 'covenant-api',
      phase: parsedPhase.success ? parsedPhase.data : DEFAULT_PHASE,
      timestamp: new Date().toISOString(),
      modules: [...PLATFORM_MODULES],
    });
  }
}
