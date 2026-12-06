import {
  bootstrapPreloadedOtel,
  getPreloadedOtelHandle,
  resetPreloadedOtelHandle,
} from './otel-preload';
import * as sdkBootstrap from './otel-sdk.bootstrap';

describe('bootstrapPreloadedOtel', () => {
  const handle: sdkBootstrap.OtelSdkBootstrapHandle = {
    active: true,
    logsActive: true,
    shutdown: () => Promise.resolve(),
  };

  afterEach(() => {
    resetPreloadedOtelHandle();
    jest.restoreAllMocks();
  });

  it('does not start the SDK when OTEL_ENABLED is not "true"', () => {
    const start = jest.spyOn(sdkBootstrap, 'startOtelNodeSdk');

    expect(bootstrapPreloadedOtel({})).toBeNull();
    expect(bootstrapPreloadedOtel({ OTEL_ENABLED: 'false' })).toBeNull();
    expect(start).not.toHaveBeenCalled();
    expect(getPreloadedOtelHandle()).toBeNull();
  });

  it('starts the SDK once with process env values and keeps the handle', () => {
    const start = jest
      .spyOn(sdkBootstrap, 'startOtelNodeSdk')
      .mockReturnValue(handle);

    const env = {
      OTEL_ENABLED: 'true',
      NODE_ENV: 'production',
      OTEL_SERVICE_NAME: 'covenant-api',
      OTEL_SERVICE_VERSION: '1.2.3',
      OTEL_EXPORTER_OTLP_ENDPOINT: 'https://otlp.example.test/otlp',
    };

    expect(bootstrapPreloadedOtel(env)).toBe(handle);
    expect(bootstrapPreloadedOtel(env)).toBe(handle);
    expect(getPreloadedOtelHandle()).toBe(handle);
    expect(start).toHaveBeenCalledTimes(1);
    expect(start).toHaveBeenCalledWith({
      enabled: true,
      isTestEnv: false,
      serviceName: 'covenant-api',
      serviceVersion: '1.2.3',
      environment: 'production',
      otlpEndpoint: 'https://otlp.example.test/otlp',
    });
  });

  it('applies service defaults and flags the test environment', () => {
    const start = jest
      .spyOn(sdkBootstrap, 'startOtelNodeSdk')
      .mockReturnValue(handle);

    bootstrapPreloadedOtel({ OTEL_ENABLED: 'true', NODE_ENV: 'test' });

    expect(start).toHaveBeenCalledWith({
      enabled: true,
      isTestEnv: true,
      serviceName: 'covenant-api',
      serviceVersion: '0.1.0',
      environment: 'test',
      otlpEndpoint: '',
    });
  });
});
