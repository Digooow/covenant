import { ServiceUnavailableException } from '@nestjs/common';
import { assertSafeOutboundUrl } from '../../common/http/safe-outbound-http';
import { WEATHER_FETCH_TIMEOUT_MS } from './weather-source.port';

/** GET de JSON numa fonte pública de clima, com host permitido, timeout e sem redirect. */
export async function fetchWeatherJson(
  url: string,
  allowedHost: string,
  headers: Readonly<Record<string, string>>,
): Promise<unknown> {
  const safeUrl = await assertSafeOutboundUrl(url, [allowedHost]);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), WEATHER_FETCH_TIMEOUT_MS);
  try {
    const response = await fetch(safeUrl.toString(), {
      method: 'GET',
      signal: controller.signal,
      redirect: 'error',
      headers,
    });
    if (!response.ok) {
      throw new ServiceUnavailableException(
        `Fonte de clima ${allowedHost} retornou HTTP ${response.status}.`,
      );
    }
    return (await response.json()) as unknown;
  } finally {
    clearTimeout(timer);
  }
}
