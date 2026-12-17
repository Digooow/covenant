import type { PrismaService } from '../../infra/prisma.service';
import { AdminRepository } from './admin.repository';

describe('AdminRepository.retryFailedOutboxEvent', () => {
  it('gives a FAILED row a full retry budget again', async () => {
    const updateMany = jest.fn().mockResolvedValue({ count: 1 });
    const repository = new AdminRepository({
      outboxEvent: { updateMany },
    } as unknown as PrismaService);

    await expect(repository.retryFailedOutboxEvent('evt-1')).resolves.toEqual({
      status: 'applied',
      payload: { retried: true, eventId: 'evt-1', status: 'PENDING' },
    });
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: 'evt-1', status: 'FAILED' },
      data: {
        status: 'PENDING',
        processedAt: null,
        retryCount: 0,
        nextRetryAt: null,
        lastError: null,
      },
    });
  });
});
