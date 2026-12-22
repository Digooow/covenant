import { Controller, Get, Header, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  type WorldWeatherGlobal,
  type WorldWeatherQuery,
  WorldWeatherQuerySchema,
  type WorldWeatherReport,
} from '@covenant/shared';
import { Public } from '../../common/decorators/public.decorator';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { WeatherService } from './weather.service';

/** Clima real do céu (MEL-62): público, sem dado de conta, com cache no navegador e na borda. */
@Public()
@Throttle({ default: { limit: 60, ttl: 60_000 } })
@Controller('world/weather')
export class WeatherController {
  constructor(private readonly weather: WeatherService) {}

  @Get()
  @Header('Cache-Control', 'public, max-age=300')
  report(
    @Query(new ZodValidationPipe(WorldWeatherQuerySchema))
    query: WorldWeatherQuery,
  ): Promise<WorldWeatherReport> {
    return this.weather.reportFor(query);
  }

  @Get('global')
  @Header('Cache-Control', 'public, max-age=900')
  global(): Promise<WorldWeatherGlobal> {
    return this.weather.globalReport();
  }
}
