import {
  REDIS_ERROR_LOG_INTERVAL_MS,
  createLazyRedisClient,
  createThrottledErrorReporter,
  parseRedisJson,
  toThrottleRecord,
} from './redis-client.util';

const START_MS = 1_000_000;

describe('redis-client.util', () => {
  it('creates a lazy client that only enables TLS for rediss:// URLs', () => {
    const plain = createLazyRedisClient('redis://127.0.0.1:6379');
    const secure = createLazyRedisClient('rediss://cache.example:6380');

    expect(plain.status).toBe('wait');
    expect(plain.options.lazyConnect).toBe(true);
    expect(plain.options.enableOfflineQueue).toBe(false);
    expect(plain.options.tls).toBeUndefined();
    expect(secure.options.tls).toEqual({});

    plain.disconnect();
    secure.disconnect();
  });

  it('reports the first error and drops repeats inside the interval', () => {
    let nowMs = START_MS;
    const report = jest.fn();
    const onError = createThrottledErrorReporter(report, () => nowMs);

    onError(new Error('primeiro'));
    nowMs += REDIS_ERROR_LOG_INTERVAL_MS - 1;
    onError(new Error('repetido'));
    nowMs += 1;
    onError(new Error('depois do intervalo'));

    expect(report).toHaveBeenCalledTimes(2);
    expect(report).toHaveBeenNthCalledWith(1, new Error('primeiro'));
    expect(report).toHaveBeenNthCalledWith(2, new Error('depois do intervalo'));
  });

  it('parses stored JSON and returns null for empty or corrupted values', () => {
    expect(parseRedisJson<{ id: number }>('{"id":7}')).toEqual({ id: 7 });
    expect(parseRedisJson(null)).toBeNull();
    expect(parseRedisJson('')).toBeNull();
    expect(parseRedisJson('{corrompido')).toBeNull();
  });

  it('maps the throttle Lua reply and falls back to safe defaults', () => {
    expect(toThrottleRecord([3, 40, 1, 12], 60_000)).toEqual({
      totalHits: 3,
      timeToExpire: 40,
      isBlocked: true,
      timeToBlockExpire: 12,
    });
    expect(toThrottleRecord([], 1_500)).toEqual({
      totalHits: 1,
      timeToExpire: 2,
      isBlocked: false,
      timeToBlockExpire: 0,
    });
  });
});
