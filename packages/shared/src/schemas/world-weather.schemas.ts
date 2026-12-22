import * as z from 'zod';
import { WORLD_SYNC_LIMITS, WorldMapIdSchema } from './world-sync.schemas';

/** Clima real por região (MEL-62, docs/design-de-jogo/ceu-e-clima-real.md §4.5). */
export const WORLD_WEATHER_CONDITIONS = [
  'clear',
  'partly',
  'overcast',
  'fog',
  'drizzle',
  'rain',
  'snow',
  'thunderstorm',
] as const;

export const WorldWeatherConditionSchema = z.enum(WORLD_WEATHER_CONDITIONS);
export type WorldWeatherCondition = z.infer<typeof WorldWeatherConditionSchema>;

export const WORLD_WEATHER_SOURCES = ['open-meteo', 'fallback'] as const;
export const WorldWeatherSourceSchema = z.enum(WORLD_WEATHER_SOURCES);
export type WorldWeatherSource = z.infer<typeof WorldWeatherSourceSchema>;

export const WORLD_WEATHER_ALERT_KINDS = [
  'tornado',
  'severe-thunderstorm',
  'tropical-cyclone',
] as const;
export const WorldWeatherAlertKindSchema = z.enum(WORLD_WEATHER_ALERT_KINDS);
export type WorldWeatherAlertKind = z.infer<typeof WorldWeatherAlertKindSchema>;

const latitude = z.number().min(-90).max(90);
const longitude = z.number().min(-180).max(180);
const share = z.number().min(0).max(1);

export const WorldWeatherSampleSchema = z
  .object({
    latDeg: latitude,
    lonDeg: longitude,
    condition: WorldWeatherConditionSchema,
    weatherCode: z.number().int().min(0).max(99),
    cloudCover: share,
    cloudLow: share,
    cloudMid: share,
    cloudHigh: share,
    precipitationMmH: z.number().min(0).max(500),
    snowfallCmH: z.number().min(0).max(100),
    temperatureC: z.number().min(-100).max(70),
    windSpeedMps: z.number().min(0).max(150),
    windGustMps: z.number().min(0).max(200),
    windFromDeg: z.number().min(0).max(360),
    visibilityM: z.number().min(0).max(200_000),
  })
  .strict();
export type WorldWeatherSample = z.infer<typeof WorldWeatherSampleSchema>;

export const WorldWeatherAlertSchema = z
  .object({
    kind: WorldWeatherAlertKindSchema,
    latDeg: latitude,
    lonDeg: longitude,
    radiusKm: z.number().min(0).max(5_000),
    expiresAt: z.iso.datetime(),
    headline: z.string().max(200),
  })
  .strict();
export type WorldWeatherAlert = z.infer<typeof WorldWeatherAlertSchema>;

export const WorldWeatherCellSchema = z
  .object({ id: z.string().regex(/^c\d{1,3}_\d{1,3}$/), latDeg: latitude, lonDeg: longitude })
  .strict();
export type WorldWeatherCell = z.infer<typeof WorldWeatherCellSchema>;

/** Chuva e frio dos últimos 30 dias da célula, para as estações reais (estacoes-e-duracao-real.md §2). */
export const WorldWeatherClimateSchema = z
  .object({
    rain30dMm: z.number().min(0).max(20_000),
    freezingStreakDays: z.number().int().min(0).max(31),
    days: z.number().int().min(0).max(31),
    observedAt: z.iso.datetime(),
  })
  .strict();
export type WorldWeatherClimate = z.infer<typeof WorldWeatherClimateSchema>;

export const WorldWeatherReportSchema = z
  .object({
    cell: WorldWeatherCellSchema,
    observedAt: z.iso.datetime(),
    source: WorldWeatherSourceSchema,
    stale: z.boolean(),
    current: WorldWeatherSampleSchema,
    neighbors: z.array(WorldWeatherSampleSchema).max(8),
    alerts: z.array(WorldWeatherAlertSchema).max(32),
    /** Nulo sem histórico (fonte fora do ar ou orçamento gasto): vale o calendário. */
    climate: WorldWeatherClimateSchema.nullable(),
  })
  .strict();
export type WorldWeatherReport = z.infer<typeof WorldWeatherReportSchema>;

export const WorldWeatherGlobalSchema = z
  .object({
    observedAt: z.iso.datetime(),
    source: WorldWeatherSourceSchema,
    stale: z.boolean(),
    samples: z.array(WorldWeatherSampleSchema).max(400),
  })
  .strict();
export type WorldWeatherGlobal = z.infer<typeof WorldWeatherGlobalSchema>;

const coordinate = z.coerce
  .number()
  .min(-WORLD_SYNC_LIMITS.WORLD_HALF_EXTENT_M)
  .max(WORLD_SYNC_LIMITS.WORLD_HALF_EXTENT_M);

export const WorldWeatherQuerySchema = z
  .object({ mapId: WorldMapIdSchema, x: coordinate, z: coordinate })
  .strict();
export type WorldWeatherQuery = z.infer<typeof WorldWeatherQuerySchema>;
