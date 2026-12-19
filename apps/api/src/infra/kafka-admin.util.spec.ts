import { KAFKA_TOPICS } from '@covenant/shared';
import type { Admin } from 'kafkajs';
import { collectKafkaAdminSummary } from './kafka-admin.util';

function adminWith(
  groupOffsets: Record<
    string,
    { topic: string; partitions: { partition: number; offset: string }[] }[]
  >,
): Admin {
  return {
    connect: jest.fn().mockResolvedValue(undefined),
    disconnect: jest.fn().mockResolvedValue(undefined),
    listTopics: jest.fn().mockResolvedValue([KAFKA_TOPICS.WORLD_EVENTS]),
    fetchTopicOffsets: jest.fn((topic: string) =>
      Promise.resolve(
        topic === KAFKA_TOPICS.WORLD_EVENTS
          ? [{ partition: 0, high: '100', low: '0', offset: '100' }]
          : [{ partition: 0, high: '40', low: '0', offset: '40' }],
      ),
    ),
    listGroups: jest.fn().mockResolvedValue({
      groups: Object.keys(groupOffsets).map((groupId) => ({
        groupId,
        protocolType: 'consumer',
      })),
    }),
    fetchOffsets: jest.fn(({ groupId }: { groupId: string }) =>
      Promise.resolve(groupOffsets[groupId] ?? []),
    ),
  } as unknown as Admin;
}

describe('collectKafkaAdminSummary', () => {
  it('conta lag só nos tópicos em que o grupo gravou offset', async () => {
    const summary = await collectKafkaAdminSummary(
      adminWith({
        'covenant-email-mailer': [
          {
            topic: KAFKA_TOPICS.WORLD_EVENTS,
            partitions: [{ partition: 0, offset: '-1' }],
          },
          {
            topic: KAFKA_TOPICS.NOTIFICATIONS_EMAIL,
            partitions: [{ partition: 0, offset: '35' }],
          },
        ],
      }),
    );

    expect(summary.consumerGroups).toEqual([
      { groupId: 'covenant-email-mailer', totalLag: 5 },
    ]);
  });
});
