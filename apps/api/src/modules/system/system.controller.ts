import { Controller, Get } from '@nestjs/common';
import {
  PLATFORM_MODULES,
  SystemBootstrapSchema,
  type SystemBootstrap,
} from '@covenant/shared';
import { Public } from '../../common/decorators/public.decorator';

const DEFAULT_PHASE: SystemBootstrap['phase'] = 'phase-2';

@Public()
@Controller('system')
export class SystemController {
  @Get('bootstrap')
  getBootstrap(): SystemBootstrap {
    const parsedPhase = SystemBootstrapSchema.shape.phase.safeParse(
      process.env['COVENANT_PHASE']?.trim(),
    );

    return SystemBootstrapSchema.parse({
      service: 'covenant-api',
      phase: parsedPhase.success ? parsedPhase.data : DEFAULT_PHASE,
      timestamp: new Date().toISOString(),
      modules: [...PLATFORM_MODULES],
    });
  }
}
