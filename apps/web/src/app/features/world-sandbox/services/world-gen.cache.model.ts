import {
  type WorldGenRequest,
  type WorldGenResponse,
  collectTransferableBuffers,
} from './world-gen.protocol';

/**
 * Cache do terreno gerado no disco do navegador: o que os workers geraram numa
 * visita fica guardado e a próxima entrada lê de lá em vez de gerar de novo.
 * A grama fica de fora (são milhares de tiles grandes e baratos de gerar).
 */
export const WORLD_GEN_CACHE = {
  /** Tamanho máximo no disco; os mais antigos (pelo último uso) saem primeiro. */
  MAX_BYTES: 600 * 1024 * 1024,
  /** Leitura que demora mais que isso conta como ausente (gera no worker). */
  READ_TIMEOUT_MS: 2_000,
  /** A cada tantas gravações de um worker, confere o tamanho e tira os mais antigos. */
  TRIM_EVERY_WRITES: 64,
} as const;

export interface WorldGenCacheStore {
  read(key: string): Promise<WorldGenResponse | undefined>;
  /** Grava na hora (o navegador copia antes de o resultado ser transferido). */
  write(key: string, value: WorldGenResponse, bytes: number): void;
}

/** Duas somas de 32 bits sobre a máscara (64 bits, com a contagem junto). */
function maskHash(mask: Uint8Array): string {
  let fnv = 0x811c9dc5;
  let djb = 5381;
  for (const byte of mask) {
    fnv = Math.imul(fnv ^ byte, 0x01000193) >>> 0;
    djb = (Math.imul(djb, 33) + byte) >>> 0;
  }
  return `${fnv.toString(16)}${djb.toString(16)}`;
}

/** Chave do resultado no cache; null para o que não é guardado. */
export function worldGenCacheKey(request: WorldGenRequest): string | null {
  if (request.kind === 'chunk') {
    return `chunk|${request.mapId}|${request.key.cx},${request.key.cz}`;
  }
  if (request.kind === 'farTile') {
    const { level, tile } = request;
    const mask = `${request.openCount}:${maskHash(request.openMask)}`;
    return `far|${request.mapId}|${level.tileChunks}x${level.cells}|${tile.cx},${tile.cz}|${mask}`;
  }
  return null;
}

export function responseBytes(response: WorldGenResponse): number {
  let total = 0;
  for (const buffer of collectTransferableBuffers(response)) total += buffer.byteLength;
  return total;
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | undefined> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(undefined), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      () => {
        clearTimeout(timer);
        resolve(undefined);
      },
    );
  });
}

/** Lê do cache quando dá; senão gera e guarda. Qualquer falha do cache só faz gerar. */
export async function executeWithCache(
  request: WorldGenRequest,
  store: WorldGenCacheStore | null,
  execute: (request: WorldGenRequest) => WorldGenResponse,
): Promise<WorldGenResponse> {
  const key = store ? worldGenCacheKey(request) : null;
  if (!store || !key) return execute(request);
  const startedAt = performance.now();
  const hit = await withTimeout(store.read(key), WORLD_GEN_CACHE.READ_TIMEOUT_MS);
  if (hit?.kind === request.kind) {
    return { ...hit, id: request.id, durationMs: performance.now() - startedAt };
  }
  const response = execute(request);
  if (response.kind !== 'error') {
    try {
      store.write(key, response, responseBytes(response));
    } catch (error) {
      const reason = error instanceof Error ? error.name : 'UnknownError';
      console.warn(`[WorldGenCache] Falha ao gravar no cache (${reason}).`);
    }
  }
  return response;
}
