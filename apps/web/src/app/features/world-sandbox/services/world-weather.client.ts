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
  RETRY_BASE_MS: 15_000,
  RETRY_MAX_STEPS: 3,
} as const;

interface WeatherRequest {
  readonly point: { readonly x: number; readonly z: number };
  readonly earth: EarthCoordinates;
  readonly cell: string;
  readonly nowMs: number;
}

type WeatherFetchResult =
  | { readonly status: 'ok'; readonly data: WorldWeatherReport }
  | { readonly status: 'error'; readonly reason: string }
  | { readonly status: 'aborted' };

function isAbortError(error: unknown): boolean {
  return (
    typeof error === 'object' && error !== null && 'name' in error && error.name === 'AbortError'
  );
}

function nextRetryDelayMs(retryCount: number): number {
  const step = Math.min(retryCount, WEATHER_CLIENT.RETRY_MAX_STEPS);
  return Math.min(WORLD_WEATHER.CLIENT_REFRESH_MS, WEATHER_CLIENT.RETRY_BASE_MS * 2 ** step);
}

async function fetchWeatherReport(
  fetchFn: WeatherFetch,
  url: string,
  signal: AbortSignal,
): Promise<WeatherFetchResult> {
  try {
    const response = await fetchFn(url, { credentials: 'same-origin', signal });
    if (signal.aborted) return { status: 'aborted' };
    if (!response.ok) return { status: 'error', reason: `http_${response.status}` };
    const raw: unknown = await response.json();
    if (signal.aborted) return { status: 'aborted' };
    const parsed = WorldWeatherReportSchema.safeParse(raw);
    if (!parsed.success) return { status: 'error', reason: 'invalid_payload' };
    return { status: 'ok', data: parsed.data };
  } catch (error) {
    if (signal.aborted || isAbortError(error)) return { status: 'aborted' };
    return { status: 'error', reason: 'network_error' };
  }
}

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

interface WeatherFeedState {
  report: WorldWeatherReport | null;
  blended: BlendedWeather | null;
  lastFetchMs: number;
  lastCheckMs: number;
  nextRetryMs: number;
  retryCount: number;
  cellId: string;
  pending: boolean;
  disposed: boolean;
}

function createWeatherFeedState(): WeatherFeedState {
  return {
    report: null,
    blended: null,
    lastFetchMs: Number.NEGATIVE_INFINITY,
    lastCheckMs: Number.NEGATIVE_INFINITY,
    nextRetryMs: Number.NEGATIVE_INFINITY,
    retryCount: 0,
    cellId: '',
    pending: false,
    disposed: false,
  };
}

function remixWeather(state: WeatherFeedState, earth: EarthCoordinates): void {
  if (state.report) {
    state.blended = blendWeatherSamples(earth, [state.report.current, ...state.report.neighbors]);
  }
}

function applyWeatherResult(
  state: WeatherFeedState,
  request: WeatherRequest,
  result: WeatherFetchResult,
): void {
  if (state.disposed || result.status === 'aborted') return;
  if (result.status === 'error') {
    console.warn('[WorldWeather] Falha ao buscar clima.', { reason: result.reason });
    state.nextRetryMs = request.nowMs + nextRetryDelayMs(state.retryCount);
    state.retryCount += 1;
    return;
  }
  state.report = result.data;
  state.cellId = request.cell;
  state.lastFetchMs = request.nowMs;
  state.retryCount = 0;
  state.nextRetryMs = Number.NEGATIVE_INFINITY;
  remixWeather(state, request.earth);
}

export function startWorldWeatherFeed(
  layout: WorldMapLayout,
  fetchFn: WeatherFetch = (url, init) => fetch(url, init),
): WorldWeatherFeed {
  const state = createWeatherFeedState();
  const controller = new AbortController();

  const load = async (request: WeatherRequest): Promise<void> => {
    state.pending = true;
    try {
      const url = weatherUrl(layout, request.point);
      const result = await fetchWeatherReport(fetchFn, url, controller.signal);
      applyWeatherResult(state, request, result);
    } finally {
      state.pending = false;
    }
  };

  return {
    current: () => state.blended,
    alerts: () => state.report?.alerts ?? [],
    climate: () => state.report?.climate ?? null,
    tick: (point, nowMs) => {
      if (state.disposed || nowMs - state.lastCheckMs < WEATHER_CLIENT.CELL_CHECK_MS) return;
      state.lastCheckMs = nowMs;
      const earth = earthCoordinatesAt(layout, point);
      const cell = weatherCellFor(earth).id;
      remixWeather(state, earth);
      if (state.pending || nowMs < state.nextRetryMs) return;
      const due = nowMs - state.lastFetchMs >= WORLD_WEATHER.CLIENT_REFRESH_MS;
      if (cell === state.cellId && !due) return;
      void load({ point, earth, cell, nowMs });
    },
    dispose: () => {
      state.disposed = true;
      controller.abort();
    },
  };
}
