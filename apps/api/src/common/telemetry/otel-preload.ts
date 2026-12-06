import {
  type OtelSdkBootstrapHandle,
  startOtelNodeSdk,
} from './otel-sdk.bootstrap';

const DEFAULT_SERVICE_NAME = 'covenant-api';
const DEFAULT_SERVICE_VERSION = '0.1.0';
const DEFAULT_ENVIRONMENT = 'development';
const OTEL_ENABLED_VALUE = 'true';

let preloadedHandle: OtelSdkBootstrapHandle | null = null;

/**
 * Inicia o SDK OpenTelemetry antes de qualquer `require('http')` do Nest/Express.
 * Só assim o `HttpInstrumentation` consegue criar os spans de requisição.
 * Lê apenas o ambiente do processo (Azure/Docker); sem ele, o
 * `OpenTelemetryService` inicia o SDK mais tarde, como no desenvolvimento local.
 */
export function bootstrapPreloadedOtel(
  env: NodeJS.ProcessEnv,
): OtelSdkBootstrapHandle | null {
  if (preloadedHandle) {
    return preloadedHandle;
  }
  if (env['OTEL_ENABLED'] !== OTEL_ENABLED_VALUE) {
    return null;
  }
  const environment = env['NODE_ENV'] ?? DEFAULT_ENVIRONMENT;
  preloadedHandle = startOtelNodeSdk({
    enabled: true,
    isTestEnv: environment === 'test',
    serviceName: env['OTEL_SERVICE_NAME'] || DEFAULT_SERVICE_NAME,
    serviceVersion: env['OTEL_SERVICE_VERSION'] || DEFAULT_SERVICE_VERSION,
    environment,
    otlpEndpoint: env['OTEL_EXPORTER_OTLP_ENDPOINT'] ?? '',
  });
  return preloadedHandle;
}

export function getPreloadedOtelHandle(): OtelSdkBootstrapHandle | null {
  return preloadedHandle;
}

export function resetPreloadedOtelHandle(): void {
  preloadedHandle = null;
}
