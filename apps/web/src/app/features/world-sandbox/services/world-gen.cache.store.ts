import { WORLD_GEN_CACHE, type WorldGenCacheStore } from './world-gen.cache.model';
import type { WorldGenResponse } from './world-gen.protocol';

const DB_NAME = 'covenant-world-gen';
const PAYLOADS = 'payloads';
const USAGE = 'usage';
const OPEN_TIMEOUT_MS = 3_000;

/** Uso de cada resultado guardado (fica separado para o corte não ler os dados grandes). */
export interface CacheUsage {
  readonly key: string;
  readonly version: string;
  readonly bytes: number;
  readonly at: number;
}

/** O que sai: tudo de outra versão do jogo e, depois, os mais antigos até caber no limite. */
export function planCacheTrim(
  usage: readonly CacheUsage[],
  version: string,
  maxBytes: number,
): string[] {
  const doomed = usage.filter((entry) => entry.version !== version).map((entry) => entry.key);
  const current = usage.filter((entry) => entry.version === version).sort((a, b) => a.at - b.at);
  let total = current.reduce((sum, entry) => sum + entry.bytes, 0);
  for (const entry of current) {
    if (total <= maxBytes) break;
    doomed.push(entry.key);
    total -= entry.bytes;
  }
  return doomed;
}

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB'));
  });
}

function openDatabase(factory: IDBFactory): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), OPEN_TIMEOUT_MS);
    const done = (db: IDBDatabase | null) => {
      clearTimeout(timer);
      resolve(db);
    };
    const open = factory.open(DB_NAME, 1);
    open.onupgradeneeded = () => {
      open.result.createObjectStore(PAYLOADS);
      open.result.createObjectStore(USAGE, { keyPath: 'key' });
    };
    open.onsuccess = () => done(open.result);
    open.onerror = () => done(null);
    open.onblocked = () => done(null);
  });
}

async function trim(db: IDBDatabase, version: string): Promise<void> {
  const usage = await request(
    db.transaction(USAGE, 'readonly').objectStore(USAGE).getAll() as IDBRequest<CacheUsage[]>,
  );
  const doomed = planCacheTrim(usage, version, WORLD_GEN_CACHE.MAX_BYTES);
  if (doomed.length === 0) return;
  const tx = db.transaction([PAYLOADS, USAGE], 'readwrite');
  for (const key of doomed) {
    tx.objectStore(PAYLOADS).delete(key);
    tx.objectStore(USAGE).delete(key);
  }
}

const TOUCH_FLUSH_EVERY = 32;

function flushPendingTouches(store: IDBObjectStore, pending: Map<string, CacheUsage>): void {
  for (const entry of pending.values()) store.put(entry);
  pending.clear();
}

/** Abre o cache no disco do navegador; null quando não há IndexedDB ou ele não abre. */
export async function openWorldGenCacheStore(
  version: string | null,
  factory: IDBFactory | null = globalThis.indexedDB ?? null,
): Promise<WorldGenCacheStore | null> {
  if (!version || !factory) return null;
  const db = await openDatabase(factory);
  if (!db) return null;
  await trim(db, version).catch(() => undefined);
  let writes = 0;
  const pendingTouches = new Map<string, CacheUsage>();
  const queueTouch = (key: string, bytes: number) => {
    pendingTouches.set(key, { key, version, bytes, at: Date.now() } satisfies CacheUsage);
    if (pendingTouches.size < TOUCH_FLUSH_EVERY) return;
    flushPendingTouches(db.transaction(USAGE, 'readwrite').objectStore(USAGE), pendingTouches);
  };
  return {
    async read(key) {
      const id = `${version}|${key}`;
      const stored = await request(
        db.transaction(PAYLOADS, 'readonly').objectStore(PAYLOADS).get(id) as IDBRequest<
          { readonly value: WorldGenResponse; readonly bytes: number } | undefined
        >,
      );
      if (stored) queueTouch(id, stored.bytes);
      return stored?.value;
    },
    write(key, value, bytes) {
      const id = `${version}|${key}`;
      const tx = db.transaction([PAYLOADS, USAGE], 'readwrite');
      tx.objectStore(PAYLOADS).put({ value, bytes }, id);
      const usageStore = tx.objectStore(USAGE);
      pendingTouches.delete(id);
      if (pendingTouches.size > 0) flushPendingTouches(usageStore, pendingTouches);
      usageStore.put({ key: id, version, bytes, at: Date.now() } satisfies CacheUsage);
      writes += 1;
      if (writes % WORLD_GEN_CACHE.TRIM_EVERY_WRITES === 0)
        void trim(db, version).catch(() => undefined);
    },
  };
}

const WORLD_GEN_CACHE_SCHEMA_VERSION = 'v2';
const SAFE_WORKER_PATH = /^\/[A-Za-z0-9._/-]+$/;
const FNV1A_OFFSET_BASIS = 0x811c9dc5;
const FNV1A_PRIME = 0x01000193;
const DJB2_OFFSET_BASIS = 5381;
const DJB2_MULTIPLIER = 33;

function resolveSameOriginWorkerPath(
  url: string | undefined,
  origin: string | undefined,
): string | null {
  if (!url || !origin || url.includes('..')) return null;
  const parsed = new URL(url, origin);
  if (
    parsed.origin !== origin ||
    (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') ||
    parsed.pathname.startsWith('//') ||
    parsed.pathname.includes('..') ||
    !SAFE_WORKER_PATH.test(parsed.pathname)
  ) {
    return null;
  }
  return parsed.pathname;
}

function fallbackHashHex16(bytes: Uint8Array): string {
  let fnv = FNV1A_OFFSET_BASIS;
  let djb = DJB2_OFFSET_BASIS;
  for (const byte of bytes) {
    fnv = Math.imul(fnv ^ byte, FNV1A_PRIME) >>> 0;
    djb = (Math.imul(djb, DJB2_MULTIPLIER) ^ byte) >>> 0;
  }
  return fnv.toString(16).padStart(8, '0') + djb.toString(16).padStart(8, '0');
}

/** Versão determinística local do gerador (evita fetch do script e mitiga tssecurity:S8476). */
export async function workerScriptVersion(
  url: string | undefined,
  origin: string | undefined = globalThis.location?.origin,
  fingerprint = '',
): Promise<string | null> {
  try {
    const safePath = resolveSameOriginWorkerPath(url, origin);
    if (!safePath) return null;
    const seed = `${WORLD_GEN_CACHE_SCHEMA_VERSION}|${safePath}|${fingerprint}`;
    const bytes = new TextEncoder().encode(seed);
    const subtle = globalThis.crypto?.subtle;
    if (!subtle) {
      return fallbackHashHex16(bytes);
    }
    const digest = await subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest).slice(0, 8), (byte) =>
      byte.toString(16).padStart(2, '0'),
    ).join('');
  } catch (error) {
    const reason = error instanceof Error ? error.name : 'UnknownError';
    console.warn('[WorldGenCache] Falha ao calcular versão do worker.', { reason });
    return null;
  }
}
