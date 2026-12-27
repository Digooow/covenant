import { afterEach, describe, expect, it, vi } from 'vitest';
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
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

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

  it('derives a deterministic local 16-hex version without calling fetch', async () => {
    const fetchMock = vi.fn(() => Promise.reject(new Error('fetch must not be called')));
    vi.stubGlobal('fetch', fetchMock);

    expect(await workerScriptVersion(undefined)).toBeNull();
    expect(await workerScriptVersion('https://evil.example/worker-1.js', 'https://x')).toBeNull();
    expect(await workerScriptVersion('https://x/foo/../worker-1.js', 'https://x')).toBeNull();
    expect(await workerScriptVersion('https://x//worker-1.js', 'https://x')).toBeNull();
    expect(await workerScriptVersion('https://x/bad path.js', 'https://x')).toBeNull();
    expect(await workerScriptVersion('javascript:alert(1)', 'https://x')).toBeNull();

    const v1 = await workerScriptVersion('https://x/worker-1.js', 'https://x', 'fp-a');
    const v1Repeat = await workerScriptVersion('https://x/worker-1.js', 'https://x', 'fp-a');
    const vPath = await workerScriptVersion('https://x/worker-2.js', 'https://x', 'fp-a');
    const vFingerprint = await workerScriptVersion('https://x/worker-1.js', 'https://x', 'fp-b');

    expect(v1).toMatch(/^[0-9a-f]{16}$/);
    expect(v1Repeat).toBe(v1);
    expect(vPath).toMatch(/^[0-9a-f]{16}$/);
    expect(vPath).not.toBe(v1);
    expect(vFingerprint).toMatch(/^[0-9a-f]{16}$/);
    expect(vFingerprint).not.toBe(v1);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('falls back to a deterministic 16-hex hash when crypto.subtle is unavailable', async () => {
    const fetchMock = vi.fn(() => Promise.reject(new Error('fetch must not be called')));
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('crypto', {});

    const a = await workerScriptVersion('https://x/worker-1.js', 'https://x', 'fp-a');
    const aRepeat = await workerScriptVersion('https://x/worker-1.js', 'https://x', 'fp-a');
    const b = await workerScriptVersion('https://x/worker-1.js', 'https://x', 'fp-b');
    const c = await workerScriptVersion('https://x/worker-2.js', 'https://x', 'fp-a');

    expect(a).toMatch(/^[0-9a-f]{16}$/);
    expect(aRepeat).toBe(a);
    expect(b).toMatch(/^[0-9a-f]{16}$/);
    expect(b).not.toBe(a);
    expect(c).toMatch(/^[0-9a-f]{16}$/);
    expect(c).not.toBe(a);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('logs a warning and returns null when hashing throws', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.stubGlobal('crypto', {
      subtle: {
        digest: vi.fn(() => Promise.reject(new Error('digest failed'))),
      },
    });

    expect(await workerScriptVersion('https://x/worker-1.js', 'https://x', 'fp-a')).toBeNull();
    expect(warnSpy).toHaveBeenCalledOnce();
  });

  it('writes payload and usage inside a single readwrite IndexedDB transaction', async () => {
    const put = vi.fn();
    const transaction = vi.fn(() => ({
      objectStore: () => ({ put, get: vi.fn(), getAll: vi.fn() }),
    }));
    const fakeDb = {
      transaction,
      objectStoreNames: { contains: () => true },
    } as unknown as IDBDatabase;
    const factory = {
      open: () => {
        const req: Partial<IDBOpenDBRequest> & { result?: IDBDatabase } = { result: fakeDb };
        queueMicrotask(() => req.onsuccess?.call(req as IDBOpenDBRequest, new Event('success')));
        return req as IDBOpenDBRequest;
      },
    } as unknown as IDBFactory;
    const store = await openWorldGenCacheStore('v1', factory);
    expect(store).not.toBeNull();
    transaction.mockClear();
    store?.write('chunk|test|0,0', { id: 1, kind: 'error', durationMs: 0, message: 'x' }, 12);
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(transaction).toHaveBeenCalledWith(['payloads', 'usage'], 'readwrite');
    expect(put).toHaveBeenCalledTimes(2);
  });

  it('batches read hit usage touches and flushes them inside the next write transaction', async () => {
    const put = vi.fn();
    const get = vi.fn(() => {
      const req: Partial<IDBRequest> = {
        result: { value: { id: 1, kind: 'error', durationMs: 0, message: 'ok' }, bytes: 24 },
      };
      queueMicrotask(() => req.onsuccess?.call(req as IDBRequest, new Event('success')));
      return req;
    });
    const transaction = vi.fn<
      (
        storeNames: string | string[],
        mode?: IDBTransactionMode,
      ) => {
        objectStore: () => { put: typeof put; get: typeof get; getAll: ReturnType<typeof vi.fn> };
      }
    >(() => ({
      objectStore: () => ({ put, get, getAll: vi.fn() }),
    }));
    const fakeDb = {
      transaction,
      objectStoreNames: { contains: () => true },
    } as unknown as IDBDatabase;
    const factory = {
      open: () => {
        const req: Partial<IDBOpenDBRequest> & { result?: IDBDatabase } = { result: fakeDb };
        queueMicrotask(() => req.onsuccess?.call(req as IDBOpenDBRequest, new Event('success')));
        return req as IDBOpenDBRequest;
      },
    } as unknown as IDBFactory;

    const store = await openWorldGenCacheStore('v1', factory);
    transaction.mockClear();

    await store?.read('chunk|test|0,0');
    await store?.read('chunk|test|1,0');
    // Apenas transações readonly para leitura; nenhuma readwrite de touch aberta ainda.
    expect(transaction).toHaveBeenCalledTimes(2);
    expect(transaction.mock.calls.every((call) => call[1] === 'readonly')).toBe(true);
    expect(put).not.toHaveBeenCalled();

    transaction.mockClear();
    store?.write('chunk|test|2,0', { id: 2, kind: 'error', durationMs: 0, message: 'x' }, 12);
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(transaction).toHaveBeenCalledWith(['payloads', 'usage'], 'readwrite');
    // 2 touches pendentes + payload + usage da própria escrita.
    expect(put).toHaveBeenCalledTimes(4);
  });
});
