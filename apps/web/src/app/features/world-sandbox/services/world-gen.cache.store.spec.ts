import { describe, expect, it, vi } from 'vitest';
import {
  type CacheUsage,
  openWorldGenCacheStore,
  planCacheTrim,
  workerScriptVersion,
} from './world-gen.cache.store';

const usage = (key: string, version: string, bytes: number, at: number): CacheUsage => ({
  key,
  version,
  bytes,
  at,
});

describe('world gen cache store', () => {
  it('drops other game versions and then the least recently used until it fits', () => {
    const plan = planCacheTrim(
      [
        usage('old', 'v1', 10, 99),
        usage('a', 'v2', 40, 3),
        usage('b', 'v2', 40, 1),
        usage('c', 'v2', 40, 2),
      ],
      'v2',
      80,
    );
    expect(plan).toEqual(['old', 'b']);
    expect(planCacheTrim([usage('a', 'v2', 40, 3)], 'v2', 80)).toEqual([]);
  });

  it('has no store without a version or without IndexedDB', async () => {
    expect(await openWorldGenCacheStore(null)).toBeNull();
    expect(await openWorldGenCacheStore('v1', null)).toBeNull();
  });

  it('versions the generator by the worker code and gives up quietly', async () => {
    expect(await workerScriptVersion(undefined)).toBeNull();
    const body = new TextEncoder().encode('worker code').buffer;
    const fetchMock = vi.fn(() => Promise.resolve(new Response(body)));
    vi.stubGlobal('fetch', fetchMock);
    expect(await workerScriptVersion('https://evil.example/worker-1.js', 'https://x')).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    const version = await workerScriptVersion('https://x/worker-1.js', 'https://x');
    expect(version).toMatch(/^[0-9a-f]{16}$/);
    expect(fetchMock).toHaveBeenCalledWith('/worker-1.js', { cache: 'force-cache' });
    fetchMock.mockImplementationOnce(() => Promise.resolve(new Response('', { status: 404 })));
    expect(await workerScriptVersion('https://x/worker-1.js', 'https://x')).toBeNull();
    fetchMock.mockImplementationOnce(() => Promise.reject(new Error('offline')));
    expect(await workerScriptVersion('https://x/worker-1.js', 'https://x')).toBeNull();
    vi.unstubAllGlobals();
  });
});
