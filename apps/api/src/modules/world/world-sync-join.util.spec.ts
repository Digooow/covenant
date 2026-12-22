import {
  MAX_WORLD_JOINS_PER_WINDOW,
  SerializedTaskQueue,
  WORLD_JOIN_RATE_WINDOW_MS,
  WorldJoinRateLimiter,
} from './world-sync-join.util';

describe('WorldJoinRateLimiter', () => {
  it('accepts the budget per window, refuses the excess and reopens after the window', () => {
    const limiter = new WorldJoinRateLimiter();
    const accepted = Array.from({ length: MAX_WORLD_JOINS_PER_WINDOW }, () =>
      limiter.tryConsume('sock-1', 0),
    );
    expect(accepted.every(Boolean)).toBe(true);
    expect(limiter.tryConsume('sock-1', WORLD_JOIN_RATE_WINDOW_MS - 1)).toBe(
      false,
    );
    expect(limiter.tryConsume('sock-2', 0)).toBe(true);
    expect(limiter.tryConsume('sock-1', WORLD_JOIN_RATE_WINDOW_MS)).toBe(true);
  });

  it('forgets a socket on release', () => {
    const limiter = new WorldJoinRateLimiter(1, 1_000);
    expect(limiter.tryConsume('sock-1', 0)).toBe(true);
    expect(limiter.tryConsume('sock-1', 10)).toBe(false);
    limiter.release('sock-1');
    expect(limiter.tryConsume('sock-1', 20)).toBe(true);
  });
});

describe('SerializedTaskQueue', () => {
  it('runs tasks of the same key one after the other', async () => {
    const queue = new SerializedTaskQueue();
    const order: string[] = [];
    let releaseFirst: () => void = () => undefined;
    const first = queue.run('sock-1', async () => {
      await new Promise<void>((resolve) => {
        releaseFirst = resolve;
      });
      order.push('first');
    });
    const second = queue.run('sock-1', () => {
      order.push('second');
      return Promise.resolve();
    });
    await Promise.resolve();
    expect(order).toEqual([]);
    releaseFirst();
    await Promise.all([first, second]);
    expect(order).toEqual(['first', 'second']);
  });

  it('propagates a task error to its caller without blocking the next task', async () => {
    const queue = new SerializedTaskQueue();
    const failing = queue.run('sock-1', () =>
      Promise.reject(new Error('falhou')),
    );
    const next = jest.fn(() => Promise.resolve());
    const following = queue.run('sock-1', next);
    await expect(failing).rejects.toThrow('falhou');
    await following;
    expect(next).toHaveBeenCalledTimes(1);
  });
});
