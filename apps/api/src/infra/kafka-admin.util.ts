import { type AdminKafkaSummaryResponse, KAFKA_TOPICS } from '@covenant/shared';
import type { Admin } from 'kafkajs';

async function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error('Kafka admin timeout')),
          timeoutMs,
        );
      }),
    ]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

async function fetchTopicAndGroupMetadata(
  admin: Admin,
  managedTopics: readonly string[],
  timeoutMs: number,
) {
  return withTimeout(
    Promise.all([
      Promise.all(
        managedTopics.map(async (topic) => {
          const partitions = await admin
            .fetchTopicOffsets(topic)
            .catch(() => []);
          const highWatermarkTotal = partitions.reduce(
            (acc, part) => acc + Math.max(0, Number(part.high) || 0),
            0,
          );
          return {
            topic,
            partitionsCount: partitions.length,
            highWatermarkTotal,
            partitions,
          };
        }),
      ),
      admin.listGroups(),
    ]),
    timeoutMs,
  );
}

/** Resumo vazio: broker fora do ar ou Kafka desligado (`KAFKA_ENABLED=false`). */
export function buildKafkaAdminFallback(): AdminKafkaSummaryResponse {
  return {
    available: false,
    topics: [],
    consumerGroups: [],
    dlqTopic: KAFKA_TOPICS.DLQ,
    dlqEstimatedCount: 0,
    checkedAt: new Date().toISOString(),
  };
}

export async function collectKafkaAdminSummary(
  admin: Admin,
  timeoutMs = 3000,
): Promise<AdminKafkaSummaryResponse> {
  try {
    await withTimeout(admin.connect(), timeoutMs);
    const topicNames = await withTimeout(admin.listTopics(), timeoutMs);
    const managedTopics = Array.from(
      new Set([...Object.values(KAFKA_TOPICS), ...topicNames]),
    ).filter((name) => !name.startsWith('__'));

    const [topicOffsets, groupsResult] = await fetchTopicAndGroupMetadata(
      admin,
      managedTopics,
      timeoutMs,
    );
    const offsetsByTopic = new Map(
      topicOffsets.map((entry) => [entry.topic, entry.partitions]),
    );
    const consumerGroups = await withTimeout(
      Promise.all(
        groupsResult.groups.slice(0, 12).map(async (group) => {
          const groupOffsets = await admin
            .fetchOffsets({ groupId: group.groupId, topics: managedTopics })
            .catch(() => []);
          return {
            groupId: group.groupId,
            totalLag: computeGroupLag(groupOffsets, offsetsByTopic),
          };
        }),
      ),
      timeoutMs,
    );
    const dlqEntry = topicOffsets.find((t) => t.topic === KAFKA_TOPICS.DLQ);
    return {
      available: true,
      topics: topicOffsets.map(
        ({ topic, partitionsCount, highWatermarkTotal }) => ({
          topic,
          partitionsCount,
          highWatermarkTotal,
        }),
      ),
      consumerGroups,
      dlqTopic: KAFKA_TOPICS.DLQ,
      dlqEstimatedCount: dlqEntry?.highWatermarkTotal ?? 0,
      checkedAt: new Date().toISOString(),
    };
  } catch {
    return buildKafkaAdminFallback();
  } finally {
    await admin.disconnect().catch(() => undefined);
  }
}

function computeGroupLag(
  groupOffsets: ReadonlyArray<{
    readonly topic: string;
    readonly partitions: ReadonlyArray<{
      readonly partition: number;
      readonly offset: string;
    }>;
  }>,
  topicWatermarks: ReadonlyMap<
    string,
    ReadonlyArray<{ readonly partition: number; readonly high: string }>
  >,
): number {
  let lag = 0;
  for (const topicRow of groupOffsets) {
    const watermarks = topicWatermarks.get(topicRow.topic) ?? [];
    for (const part of topicRow.partitions) {
      // -1: o grupo nunca gravou offset aqui (não consome esse tópico).
      const committed = Number(part.offset);
      if (!Number.isFinite(committed) || committed < 0) continue;
      const high = Number(
        watermarks.find((w) => w.partition === part.partition)?.high ?? '0',
      );
      lag += Math.max(0, high - committed);
    }
  }
  return lag;
}
