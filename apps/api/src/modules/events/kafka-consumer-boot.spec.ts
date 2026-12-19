import { KafkaConsumerBoot } from './kafka-consumer-boot';

describe('KafkaConsumerBoot', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('doubles the wait between attempts up to the cap and stops after success', async () => {
    const start = jest
      .fn<Promise<void>, []>()
      .mockRejectedValueOnce(new Error('down'))
      .mockRejectedValueOnce(new Error('down'))
      .mockRejectedValueOnce(new Error('down'))
      .mockResolvedValue(undefined);
    const onFailure = jest.fn<void, [unknown, number, number]>();
    const boot = new KafkaConsumerBoot({
      start,
      onFailure,
      initialDelayMs: 100,
      maxDelayMs: 300,
    });

    await boot.begin();
    await jest.advanceTimersByTimeAsync(100);
    await jest.advanceTimersByTimeAsync(200);
    await jest.advanceTimersByTimeAsync(300);

    expect(
      onFailure.mock.calls.map(([, attempt, delay]) => [attempt, delay]),
    ).toEqual([
      [1, 100],
      [2, 200],
      [3, 300],
    ]);
    expect(start).toHaveBeenCalledTimes(4);

    await jest.advanceTimersByTimeAsync(10_000);
    expect(start).toHaveBeenCalledTimes(4);
  });

  it('cancels the pending retry on stop', async () => {
    const start = jest
      .fn<Promise<void>, []>()
      .mockRejectedValue(new Error('x'));
    const boot = new KafkaConsumerBoot({ start, onFailure: jest.fn() });

    await boot.begin();
    boot.stop();
    await jest.advanceTimersByTimeAsync(60_000);

    expect(start).toHaveBeenCalledTimes(1);
  });
});
