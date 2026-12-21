import type {
  AdminRedisPurgeablePrefix,
  AdminRedisQuery,
  AdminRedisSummaryResponse,
} from '@covenant/shared';
import type Redis from 'ioredis';

const SCAN_PAGE_SIZE = 250;
const MAX_SCAN_ITERATIONS = 200;
export const ADMIN_REDIS_SENSITIVE_PREFIXES = new Set([
  'sess:',
  'account_sessions:',
  'otp:',
  'rl:',
]);

function parseRedisInfoField(infoText: string, field: string): string | null {
  for (const line of infoText.split(/\r?\n/)) {
    if (line.startsWith(`${field}:`)) {
      return line.slice(field.length + 1).trim();
    }
  }
  return null;
}

async function scanPrefixKeys(params: {
  readonly client: Redis;
  readonly prefix: string;
  readonly collectLimit: number;
  readonly cursor?: string;
  readonly iteration?: number;
  readonly collected?: string[];
  readonly totalFound?: number;
}): Promise<{
  readonly count: number;
  readonly keys: string[];
  readonly truncated: boolean;
}> {
  const iteration = params.iteration ?? 0;
  const cursor = params.cursor ?? '0';
  const collected = params.collected ?? [];
  const totalFound = params.totalFound ?? 0;

  const [nextCursor, batch] = await params.client.scan(
    cursor,
    'MATCH',
    `${params.prefix}*`,
    'COUNT',
    SCAN_PAGE_SIZE,
  );
  const nextTotal = totalFound + batch.length;
  for (const key of batch) {
    if (collected.length < params.collectLimit) collected.push(key);
  }
  if (nextCursor === '0' || iteration + 1 >= MAX_SCAN_ITERATIONS) {
    return {
      count: nextTotal,
      keys: collected,
      truncated: nextCursor !== '0',
    };
  }
  return scanPrefixKeys({
    client: params.client,
    prefix: params.prefix,
    collectLimit: params.collectLimit,
    cursor: nextCursor,
    iteration: iteration + 1,
    collected,
    totalFound: nextTotal,
  });
}

async function readTtlsPipelined(
  client: Redis,
  keys: readonly string[],
): Promise<Array<{ readonly key: string; readonly ttlSec: number }>> {
  if (keys.length === 0) return [];
  const pipeline = client.pipeline();
  for (const key of keys) pipeline.ttl(key);
  const results = await pipeline.exec();
  return keys.map((key, idx) => {
    const [err, value] = results?.[idx] ?? [null, -1];
    return { key, ttlSec: !err && typeof value === 'number' ? value : -1 };
  });
}

export async function collectRedisAdminSummary(params: {
  readonly client: Redis;
  readonly prefixes: readonly string[];
  readonly query: AdminRedisQuery;
}): Promise<AdminRedisSummaryResponse> {
  const [memoryInfo, statsInfo, dbSize] = await Promise.all([
    params.client.info('memory'),
    params.client.info('stats'),
    params.client.dbsize(),
  ]);

  const usedMemoryHuman =
    parseRedisInfoField(memoryInfo, 'used_memory_human') ?? '0B';
  const hits = Number(parseRedisInfoField(statsInfo, 'keyspace_hits') ?? '0');
  const misses = Number(
    parseRedisInfoField(statsInfo, 'keyspace_misses') ?? '0',
  );
  const totalStats = hits + misses;
  const hitRatio = totalStats > 0 ? Number((hits / totalStats).toFixed(4)) : 0;

  const namespaceResults = await Promise.all(
    params.prefixes.map(async (prefix) => {
      const limit = prefix === params.query.prefix ? params.query.limit : 0;
      const scanned = await scanPrefixKeys({
        client: params.client,
        prefix,
        collectLimit: limit,
      });
      return {
        prefix,
        keysCount: scanned.count,
        sensitive: ADMIN_REDIS_SENSITIVE_PREFIXES.has(prefix),
        truncated: scanned.truncated,
        sampleKeys: scanned.keys,
      };
    }),
  );

  const selected = namespaceResults.find(
    (entry) => entry.prefix === params.query.prefix,
  );
  const isSensitiveSample = ADMIN_REDIS_SENSITIVE_PREFIXES.has(
    params.query.prefix,
  );
  const rawSampleKeys = isSensitiveSample ? [] : (selected?.sampleKeys ?? []);
  const sampleKeys = await readTtlsPipelined(params.client, rawSampleKeys);

  return {
    available: true,
    usedMemoryHuman,
    dbSize,
    hitRatio,
    namespaces: namespaceResults.map(
      ({ prefix, keysCount, sensitive, truncated }) => ({
        prefix,
        keysCount,
        sensitive,
        ...(truncated ? { truncated: true } : {}),
      }),
    ),
    sampleKeys,
    cachedAt: new Date().toISOString(),
  };
}

export async function unlinkRedisKeysByPrefix(
  client: Redis,
  prefix: AdminRedisPurgeablePrefix,
): Promise<number> {
  const scanned = await scanPrefixKeys({
    client,
    prefix,
    collectLimit: 500,
  });
  if (scanned.keys.length === 0) return 0;
  return client.unlink(...scanned.keys);
}
