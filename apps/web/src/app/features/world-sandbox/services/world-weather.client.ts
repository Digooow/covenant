import {
  type BlendedWeather,
  type EarthCoordinates,
  WORLD_WEATHER,
  type WorldMapLayout,
  type WorldWeatherAlert,
  type WorldWeatherClimate,
  type WorldWeatherReport,
  WorldWeatherReportSchema,
  blendWeatherSamples,
  earthCoordinatesAt,
  weatherCellFor,
} from '@covenant/shared';

/**
 * Clima real no cliente (MEL-62, ceu-e-clima-real.md §4.5 e §5.5): pede ao servidor o clima da
 * célula do jogador a cada 5 min ou quando ele muda de célula, e mistura as 9 amostras pela
 * posição. Sem resposta, fica com o último clima (ou nenhum, e o céu usa o padrão).
 */
const WEATHER_CLIENT = {
  ENDPOINT: '/api/v1/world/weather',
  CELL_CHECK_MS: 10_000,
} as const;

export interface WorldWeatherFeed {
  readonly current: () => BlendedWeather | null;
  readonly alerts: () => readonly WorldWeatherAlert[];
  /** Chuva e frio dos últimos 30 dias da célula (nulo sem histórico: vale o calendário). */
  readonly climate: () => WorldWeatherClimate | null;
  /** Chame com a posição do jogador; busca e remistura no ritmo certo. */
  readonly tick: (point: { readonly x: number; readonly z: number }, nowMs: number) => void;
  readonly dispose: () => void;
}

export type WeatherFetch = (url: string, init: RequestInit) => Promise<Response>;

export function weatherUrl(layout: WorldMapLayout, point: { x: number; z: number }): string {
  const params = new URLSearchParams({
    mapId: layout.mapId,
    x: point.x.toFixed(1),
    z: point.z.toFixed(1),
  });
  return `${WEATHER_CLIENT.ENDPOINT}?${params.toString()}`;
}

export function startWorldWeatherFeed(
  layout: WorldMapLayout,
  fetchFn: WeatherFetch = (url, init) => fetch(url, init),
): WorldWeatherFeed {
  let report: WorldWeatherReport | null = null;
  let blended: BlendedWeather | null = null;
  let lastFetchMs = Number.NEGATIVE_INFINITY;
  let lastCheckMs = Number.NEGATIVE_INFINITY;
  let cellId = '';
  let pending = false;
  let disposed = false;
  const controller = new AbortController();

  const remix = (earth: EarthCoordinates): void => {
    if (report) blended = blendWeatherSamples(earth, [report.current, ...report.neighbors]);
  };

  const load = (point: { x: number; z: number }, earth: EarthCoordinates): void => {
    pending = true;
    void fetchFn(weatherUrl(layout, point), {
      credentials: 'same-origin',
      signal: controller.signal,
    })
      .then(async (response) => (response.ok ? ((await response.json()) as unknown) : null))
      .then((raw) => {
        const parsed = WorldWeatherReportSchema.safeParse(raw);
        if (disposed || !parsed.success) return;
        report = parsed.data;
        remix(earth);
      })
      .catch(() => undefined)
      .finally(() => {
        pending = false;
      });
  };

  return {
    current: () => blended,
    alerts: () => report?.alerts ?? [],
    climate: () => report?.climate ?? null,
    tick: (point, nowMs) => {
      if (disposed || nowMs - lastCheckMs < WEATHER_CLIENT.CELL_CHECK_MS) return;
      lastCheckMs = nowMs;
      const earth = earthCoordinatesAt(layout, point);
      const cell = weatherCellFor(earth).id;
      remix(earth);
      const due = nowMs - lastFetchMs >= WORLD_WEATHER.CLIENT_REFRESH_MS;
      if (pending || (cell === cellId && !due)) return;
      cellId = cell;
      lastFetchMs = nowMs;
      load(point, earth);
    },
    dispose: () => {
      disposed = true;
      controller.abort();
    },
  };
}
