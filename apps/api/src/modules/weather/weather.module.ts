import { Module } from '@nestjs/common';
import { NwsAlertsSource } from './nws-alerts.source';
import { OpenMeteoClimateSource } from './open-meteo.climate-source';
import { OpenMeteoWeatherSource } from './open-meteo.weather-source';
import { WeatherCacheStore } from './weather-cache.store';
import { WeatherClimateResolver } from './weather-climate.resolver';
import { WeatherSampleResolver } from './weather-sample.resolver';
import {
  WEATHER_ALERTS_SOURCE,
  WEATHER_CLIMATE_SOURCE,
  WEATHER_SAMPLES_SOURCE,
} from './weather-source.port';
import { WeatherController } from './weather.controller';
import { WeatherService } from './weather.service';

@Module({
  controllers: [WeatherController],
  providers: [
    WeatherCacheStore,
    WeatherSampleResolver,
    WeatherClimateResolver,
    WeatherService,
    { provide: WEATHER_SAMPLES_SOURCE, useClass: OpenMeteoWeatherSource },
    { provide: WEATHER_ALERTS_SOURCE, useClass: NwsAlertsSource },
    { provide: WEATHER_CLIMATE_SOURCE, useClass: OpenMeteoClimateSource },
  ],
})
export class WeatherModule {}
