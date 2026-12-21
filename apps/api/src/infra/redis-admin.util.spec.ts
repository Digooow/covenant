import type Redis from 'ioredis';
import { collectRedisAdminSummary } from './redis-admin.util';

describe('redis-admin.util', () => {
  it('reads sample key TTLs via a single Redis pipeline and marks non-truncated scans', async () => {
    const exec = jest.fn().mockResolvedValue([
      [null, 120],
      [null, -1],
    ]);
    const ttl = jest.fn();
    const pipelineTtl = jest.fn();
    const pipeline = jest.fn(() => ({ ttl: pipelineTtl, exec }));
    const scan = jest.fn().mockResolvedValue(['0', ['world:a', 'world:b']]);
    const client = {
      info: jest
        .fn()
        .mockResolvedValueOnce('used_memory_human:1.2M\r\n')
        .mockResolvedValueOnce('keyspace_hits:8\r\nkeyspace_misses:2\r\n'),
      dbsize: jest.fn().mockResolvedValue(2),
      scan,
      ttl,
      pipeline,
    } as unknown as Redis;

    const summary = await collectRedisAdminSummary({
      client,
      prefixes: ['world:'],
      query: { prefix: 'world:', limit: 10 },
    });

    expect(ttl).not.toHaveBeenCalled();
    expect(pipeline).toHaveBeenCalledTimes(1);
    expect(pipelineTtl).toHaveBeenCalledWith('world:a');
    expect(pipelineTtl).toHaveBeenCalledWith('world:b');
    expect(summary.sampleKeys).toEqual([
      { key: 'world:a', ttlSec: 120 },
      { key: 'world:b', ttlSec: -1 },
    ]);
    expect(summary.namespaces[0]?.truncated).toBeUndefined();
    expect(summary.hitRatio).toBeCloseTo(0.8);
  });

  it('flags truncated namespaces when SCAN hits the iteration ceiling', async () => {
    const client = {
      info: jest.fn().mockResolvedValue(''),
      dbsize: jest.fn().mockResolvedValue(999),
      scan: jest.fn().mockResolvedValue(['42', ['world:k']]),
      pipeline: jest.fn(() => ({ ttl: jest.fn(), exec: jest.fn() })),
    } as unknown as Redis;

    const summary = await collectRedisAdminSummary({
      client,
      prefixes: ['world:'],
      query: { prefix: 'world:', limit: 0 },
    });

    expect(summary.namespaces[0]?.truncated).toBe(true);
    expect(summary.namespaces[0]?.keysCount).toBe(200);
  });
});
