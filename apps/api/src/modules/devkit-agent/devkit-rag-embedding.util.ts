import { createHash } from 'node:crypto';
import { tokenizeSearchTerms } from '@covenant/mcp/server';

export const RAG_EMBEDDING_DIMENSIONS = 768;

function fnv1aHash32(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.codePointAt(i) ?? 0;
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

export function normalizeVector(raw: readonly number[]): number[] {
  let sumSq = 0;
  for (const val of raw) {
    sumSq += val * val;
  }
  const norm = Math.sqrt(sumSq);
  if (norm <= 0) {
    return raw.map(() => 0);
  }
  return raw.map((val) => Number((val / norm).toFixed(6)));
}

export function computeDeterministicHashEmbedding(text: string): number[] {
  const vec = Array.from({ length: RAG_EMBEDDING_DIMENSIONS }, () => 0);
  const tokens = tokenizeSearchTerms(text);
  for (const token of tokens) {
    const idx = fnv1aHash32(token) % RAG_EMBEDDING_DIMENSIONS;
    const sign = (fnv1aHash32(`${token}:s`) & 1) === 0 ? 1 : -1;
    vec[idx] = (vec[idx] ?? 0) + sign;

    if (token.length >= 4) {
      for (let i = 0; i <= token.length - 3; i += 1) {
        const gram = token.slice(i, i + 3);
        const gramIdx = fnv1aHash32(`g:${gram}`) % RAG_EMBEDDING_DIMENSIONS;
        vec[gramIdx] = (vec[gramIdx] ?? 0) + 0.5 * sign;
      }
    }
  }
  return normalizeVector(vec);
}

export function cosineSimilarity(
  vecA: readonly number[],
  vecB: readonly number[],
): number {
  const len = Math.min(vecA.length, vecB.length);
  if (len === 0) {
    return 0;
  }
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i += 1) {
    const a = vecA[i] ?? 0;
    const b = vecB[i] ?? 0;
    dot += a * b;
    normA += a * a;
    normB += b * b;
  }
  if (normA <= 0 || normB <= 0) {
    return 0;
  }
  return Number((dot / (Math.sqrt(normA) * Math.sqrt(normB))).toFixed(4));
}

export function computeReciprocalRankFusion(
  vectorOrder: readonly string[],
  lexicalOrder: readonly string[],
  k = 60,
): Map<string, number> {
  const scores = new Map<string, number>();
  vectorOrder.forEach((id, rank) => {
    scores.set(id, (scores.get(id) ?? 0) + 1 / (k + rank + 1));
  });
  lexicalOrder.forEach((id, rank) => {
    scores.set(id, (scores.get(id) ?? 0) + 1 / (k + rank + 1));
  });
  return scores;
}

export function formatPgVectorLiteral(vec: readonly number[]): string {
  const safe = vec.map((n) => (Number.isFinite(n) ? Number(n.toFixed(6)) : 0));
  return `[${safe.join(',')}]`;
}

export function sha256Hex(content: string): string {
  return createHash('sha256').update(content, 'utf8').digest('hex');
}

export async function runWithTimeout<T>(
  operation: Promise<T>,
  timeoutMs: number,
  timeoutMessage: string,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      operation,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error(timeoutMessage)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}
