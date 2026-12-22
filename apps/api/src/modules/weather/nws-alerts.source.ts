import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type {
  WorldWeatherAlert,
  WorldWeatherAlertKind,
} from '@covenant/shared';
import { z } from 'zod';
import type { ApiEnvConfig } from '../../config/env.schema';
import { fetchWeatherJson } from './weather-http.util';
import type { WeatherAlertsSource } from './weather-source.port';

const NWS_HOST = 'api.weather.gov';
const NWS_EVENTS: ReadonlyMap<string, WorldWeatherAlertKind> = new Map([
  ['Tornado Warning', 'tornado'],
  ['Severe Thunderstorm Warning', 'severe-thunderstorm'],
]);
const NWS_URL = `https://${NWS_HOST}/alerts/active?event=${encodeURIComponent(
  [...NWS_EVENTS.keys()].join(','),
)}`;
const USER_AGENT_BASE = 'CovenantEngine/0.1';
const MAX_ALERTS = 32;
const MAX_HEADLINE = 200;
const MIN_RADIUS_KM = 5;
const EARTH_RADIUS_KM = 6_371;
const DEG = Math.PI / 180;

const PositionSchema = z.tuple([z.number(), z.number()]).rest(z.number());
const GeometrySchema = z
  .object({
    type: z.literal('Polygon'),
    coordinates: z.array(z.array(PositionSchema)),
  })
  .nullable()
  .optional();

const NwsResponseSchema = z.object({
  features: z.array(
    z.object({
      geometry: GeometrySchema,
      properties: z.object({
        event: z.string(),
        expires: z.string().nullable().optional(),
        headline: z.string().nullable().optional(),
      }),
    }),
  ),
});

type NwsFeature = z.infer<typeof NwsResponseSchema>['features'][number];

function distanceKm(
  aLat: number,
  aLon: number,
  bLat: number,
  bLon: number,
): number {
  const dLat = (bLat - aLat) * DEG;
  const dLon = (bLon - aLon) * DEG;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(aLat * DEG) * Math.cos(bLat * DEG) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Centro (média dos vértices) e raio da área de um alerta com polígono. */
export function nwsFeatureToAlert(
  feature: NwsFeature,
  nowMs: number,
): WorldWeatherAlert | null {
  const kind = NWS_EVENTS.get(feature.properties.event);
  const ring = feature.geometry?.coordinates[0];
  if (!kind || !ring || ring.length === 0) return null;
  const lat = ring.reduce((sum, p) => sum + p[1], 0) / ring.length;
  const lon = ring.reduce((sum, p) => sum + p[0], 0) / ring.length;
  const radius = ring.reduce(
    (max, p) => Math.max(max, distanceKm(lat, lon, p[1], p[0])),
    MIN_RADIUS_KM,
  );
  const expires = Date.parse(feature.properties.expires ?? '');
  if (!Number.isFinite(expires) || expires <= nowMs) return null;
  return {
    kind,
    latDeg: lat,
    lonDeg: lon,
    radiusKm: Math.min(radius, 5_000),
    expiresAt: new Date(expires).toISOString(),
    headline: (feature.properties.headline ?? kind).slice(0, MAX_HEADLINE),
  };
}

export function parseNwsAlerts(
  raw: unknown,
  nowMs: number,
): readonly WorldWeatherAlert[] {
  const alerts = NwsResponseSchema.parse(raw)
    .features.map((feature) => nwsFeatureToAlert(feature, nowMs))
    .filter((alert): alert is WorldWeatherAlert => alert !== null);
  const tornadoesFirst = [...alerts].sort(
    (a, b) => Number(b.kind === 'tornado') - Number(a.kind === 'tornado'),
  );
  return tornadoesFirst.slice(0, MAX_ALERTS);
}

/** Alertas de tornado e tempestade severa dos Estados Unidos (domínio público). */
@Injectable()
export class NwsAlertsSource implements WeatherAlertsSource {
  private readonly userAgent: string;

  constructor(config: ConfigService<ApiEnvConfig, true>) {
    const contact = config.get('WEATHER_CONTACT', { infer: true }).trim();
    this.userAgent = contact
      ? `${USER_AGENT_BASE} (${contact})`
      : USER_AGENT_BASE;
  }

  async fetchAlerts(): Promise<readonly WorldWeatherAlert[]> {
    const raw = await fetchWeatherJson(NWS_URL, NWS_HOST, {
      Accept: 'application/geo+json',
      'User-Agent': this.userAgent,
    });
    return parseNwsAlerts(raw, Date.now());
  }
}
