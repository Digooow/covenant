import * as safeHttp from '../../common/http/safe-outbound-http';
import {
  nwsFeatureToAlert,
  parseNwsAlerts,
  NwsAlertsSource,
} from './nws-alerts.source';
import {
  OpenMeteoWeatherSource,
  openMeteoUrl,
  toWeatherSample,
} from './open-meteo.weather-source';
import { weatherConfig } from '../../testing/weather-test.helpers';

const JOINVILLE = { latDeg: -26.3, lonDeg: -48.85 };
const NOW = Date.parse('2026-12-22T00:00:00Z');

function location(current: Record<string, number | null>) {
  return { latitude: -26.25, longitude: -48.75, current };
}

describe('Fontes de clima', () => {
  afterEach(() => jest.restoreAllMocks());

  it('converte a condição atual da Open-Meteo na amostra do jogo', () => {
    const sample = toWeatherSample(
      location({
        interval: 900,
        temperature_2m: 22.4,
        weather_code: 63,
        cloud_cover: 90,
        cloud_cover_low: 80,
        cloud_cover_mid: 40,
        cloud_cover_high: null,
        precipitation: 1.2,
        snowfall: 0,
        wind_speed_10m: 5,
        wind_direction_10m: 120,
        wind_gusts_10m: 9,
        visibility: 8000,
      }),
      JOINVILLE,
    );
    expect(sample.condition).toBe('rain');
    expect(sample.cloudCover).toBeCloseTo(0.9, 9);
    expect(sample.cloudHigh).toBe(0);
    expect(sample.precipitationMmH).toBeCloseTo(4.8, 9);
    expect(sample.latDeg).toBe(JOINVILLE.latDeg);
    expect(sample.windFromDeg).toBe(120);
  });

  it('monta a URL com vários pontos e pesa 1,2 por ponto', () => {
    const url = new URL(openMeteoUrl([JOINVILLE, { latDeg: 10, lonDeg: 190 }]));
    expect(url.host).toBe('api.open-meteo.com');
    expect(url.searchParams.get('latitude')).toBe('-26.300,10.000');
    expect(url.searchParams.get('longitude')).toBe('-48.850,-170.000');
    expect(url.searchParams.get('wind_speed_unit')).toBe('ms');
    expect(new OpenMeteoWeatherSource().requestWeight(9)).toBeCloseTo(10.8, 9);
  });

  it('busca e aceita resposta de um ponto só', async () => {
    jest
      .spyOn(safeHttp, 'assertSafeOutboundUrl')
      .mockResolvedValue(new URL('https://api.open-meteo.com/v1/forecast'));
    jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(
        Response.json(location({ weather_code: 0, cloud_cover: 5 })),
      );
    const [sample] = await new OpenMeteoWeatherSource().fetchSamples([
      JOINVILLE,
    ]);
    expect(sample?.condition).toBe('clear');
  });

  it('recusa resposta com número errado de pontos', async () => {
    jest
      .spyOn(safeHttp, 'assertSafeOutboundUrl')
      .mockResolvedValue(new URL('https://api.open-meteo.com/v1/forecast'));
    jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(Response.json([location({ weather_code: 0 })]));
    await expect(
      new OpenMeteoWeatherSource().fetchSamples([JOINVILLE, JOINVILLE]),
    ).rejects.toThrow('Open-Meteo');
  });

  it('transforma o polígono do alerta da NWS em centro e raio', () => {
    const alert = nwsFeatureToAlert(
      {
        geometry: {
          type: 'Polygon',
          coordinates: [
            [
              [-97.6, 35.4],
              [-97.4, 35.4],
              [-97.4, 35.6],
              [-97.6, 35.6],
            ],
          ],
        },
        properties: {
          event: 'Tornado Warning',
          expires: '2026-12-22T01:00:00Z',
          headline: 'Tornado Warning issued',
        },
      },
      NOW,
    );
    expect(alert?.kind).toBe('tornado');
    expect(alert?.latDeg).toBeCloseTo(35.5, 9);
    expect(alert?.radiusKm).toBeGreaterThan(10);
  });

  it('descarta alerta vencido, sem polígono ou de outro tipo e põe tornado primeiro', () => {
    const polygon = {
      type: 'Polygon' as const,
      coordinates: [[[-90, 30] as [number, number]]],
    };
    const alerts = parseNwsAlerts(
      {
        features: [
          {
            geometry: polygon,
            properties: {
              event: 'Severe Thunderstorm Warning',
              expires: '2026-12-22T02:00:00Z',
            },
          },
          {
            geometry: polygon,
            properties: {
              event: 'Tornado Warning',
              expires: '2026-12-22T02:00:00Z',
            },
          },
          {
            geometry: polygon,
            properties: {
              event: 'Tornado Warning',
              expires: '2026-12-21T02:00:00Z',
            },
          },
          { geometry: null, properties: { event: 'Tornado Warning' } },
          { geometry: polygon, properties: { event: 'Flood Warning' } },
        ],
      },
      NOW,
    );
    expect(alerts.map((a) => a.kind)).toEqual([
      'tornado',
      'severe-thunderstorm',
    ]);
  });

  it('manda o contato no User-Agent da NWS quando configurado', async () => {
    jest
      .spyOn(safeHttp, 'assertSafeOutboundUrl')
      .mockResolvedValue(new URL('https://api.weather.gov/alerts/active'));
    const fetchSpy = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(Response.json({ features: [] }));
    const source = new NwsAlertsSource(
      weatherConfig({ WEATHER_CONTACT: 'contato@exemplo.test' }),
    );
    await expect(source.fetchAlerts()).resolves.toEqual([]);
    const headers = new Headers(fetchSpy.mock.calls[0]?.[1]?.headers);
    expect(headers.get('User-Agent')).toContain('contato@exemplo.test');
  });

  it('falha com status não OK', async () => {
    jest
      .spyOn(safeHttp, 'assertSafeOutboundUrl')
      .mockResolvedValue(new URL('https://api.weather.gov/alerts/active'));
    jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(null, { status: 503 }));
    await expect(
      new NwsAlertsSource(weatherConfig()).fetchAlerts(),
    ).rejects.toThrow('HTTP 503');
  });
});
