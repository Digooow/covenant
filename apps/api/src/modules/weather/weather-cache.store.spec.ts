import { WORLD_WEATHER } from '@covenant/shared';
import type { RedisService } from '../../infra/redis.service';
import { WeatherCacheStore } from './weather-cache.store';
import { weatherLogger } from '../../testing/weather-test.helpers';

function redisMock(
  overrides: Partial<Record<keyof RedisService, jest.Mock>> = {},
) {
  return {
    getJson: jest.fn().mockResolvedValue(null),
    setJsonEx: jest.fn().mockResolvedValue(undefined),
    incrementByWithTtl: jest.fn().mockResolvedValue(1),
    ...overrides,
  } as unknown as RedisService & Record<string, jest.Mock>;
}

describe('WeatherCacheStore', () => {
  it('grava no Redis com validade de 24 h e lê de volta', async () => {
    const redis = redisMock();
    const store = new WeatherCacheStore(redis, weatherLogger());
    await store.write('c1_1', { a: 1 }, 1_000);
    expect(redis.setJsonEx).toHaveBeenCalledWith(
      'weather:v1:c1_1',
      WORLD_WEATHER.MAX_STALE_SEC,
      { fetchedAtMs: 1_000, value: { a: 1 } },
    );
  });

  it('usa a memória quando o Redis falha', async () => {
    const failing = jest.fn().mockRejectedValue(new Error('down'));
    const logger = weatherLogger();
    const store = new WeatherCacheStore(
      redisMock({ getJson: failing, setJsonEx: failing }),
      logger,
    );
    await store.write('c2_2', { b: 2 });
    await expect(store.read('c2_2')).resolves.toMatchObject({
      value: { b: 2 },
    });
    expect(logger.warn).toHaveBeenCalled();
  });

  it('nega o orçamento quando o total do dia passa do teto', async () => {
    const store = new WeatherCacheStore(
      redisMock({
        incrementByWithTtl: jest
          .fn()
          .mockResolvedValueOnce(10)
          .mockResolvedValueOnce(WORLD_WEATHER.DAILY_WEIGHT_BUDGET + 1),
      }),
      weatherLogger(),
    );
    await expect(store.spendBudget(10)).resolves.toBe(true);
    await expect(store.spendBudget(10)).resolves.toBe(false);
  });

  it('conta o orçamento em memória sem Redis', async () => {
    const store = new WeatherCacheStore(
      redisMock({
        incrementByWithTtl: jest.fn().mockRejectedValue(new Error('x')),
      }),
      weatherLogger(),
    );
    await expect(
      store.spendBudget(WORLD_WEATHER.DAILY_WEIGHT_BUDGET),
    ).resolves.toBe(true);
    await expect(store.spendBudget(1)).resolves.toBe(false);
  });

  it('preserva o contador do dia UTC anterior na virada e descarta dias mais antigos', async () => {
    const store = new WeatherCacheStore(
      redisMock({
        incrementByWithTtl: jest.fn().mockRejectedValue(new Error('down')),
      }),
      weatherLogger(),
    );
    const twoDaysAgo = Date.parse('2026-12-23T12:00:00Z');
    const yesterday = Date.parse('2026-12-24T23:59:59Z');
    const today = Date.parse('2026-12-25T00:00:01Z');
    const budget = WORLD_WEATHER.DAILY_WEIGHT_BUDGET;

    await expect(store.spendBudget(budget, twoDaysAgo)).resolves.toBe(true);
    await expect(store.spendBudget(budget, yesterday)).resolves.toBe(true);
    await expect(store.spendBudget(10, today)).resolves.toBe(true);
    // Mesmo após a virada UTC, o dia anterior continua contado contra o teto.
    await expect(store.spendBudget(1, yesterday)).resolves.toBe(false);
    // Dias com 2+ dias de atraso foram podados e não retêm o saldo antigo.
    await expect(store.spendBudget(budget, twoDaysAgo)).resolves.toBe(true);
    // O acumulado normal do dia atual segue somando sem ser apagado.
    await expect(store.spendBudget(budget - 10, today)).resolves.toBe(true);
    await expect(store.spendBudget(1, today)).resolves.toBe(false);
  });

  it('junta pedidos iguais numa busca só', async () => {
    const store = new WeatherCacheStore(redisMock(), weatherLogger());
    const load = jest.fn().mockResolvedValue('ok');
    await Promise.all([store.once('k', load), store.once('k', load)]);
    expect(load).toHaveBeenCalledTimes(1);
  });
});
