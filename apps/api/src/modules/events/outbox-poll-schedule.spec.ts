import { OUTBOX_POLL_TIMING, OutboxPollSchedule } from './outbox-poll-schedule';

const BATCH_SIZE = 25;
const START_MS = 1_000_000;

describe('OutboxPollSchedule idle backoff', () => {
  it('polls fast while a full batch is drained', () => {
    const schedule = new OutboxPollSchedule(START_MS);

    expect(schedule.nextDelayMs(BATCH_SIZE, BATCH_SIZE, START_MS)).toBe(
      OUTBOX_POLL_TIMING.BUSY_MS,
    );
  });

  it('keeps the active idle cadence inside the activity window', () => {
    const schedule = new OutboxPollSchedule(START_MS);
    const insideWindow = START_MS + OUTBOX_POLL_TIMING.ACTIVITY_WINDOW_MS - 1;

    expect(schedule.nextDelayMs(0, BATCH_SIZE, insideWindow)).toBe(
      OUTBOX_POLL_TIMING.ACTIVE_IDLE_MS,
    );
  });

  it('backs off exponentially up to the cap once traffic stops', () => {
    const schedule = new OutboxPollSchedule(START_MS);
    const idleNow = START_MS + OUTBOX_POLL_TIMING.ACTIVITY_WINDOW_MS;
    const delays = Array.from({ length: 12 }, () =>
      schedule.nextDelayMs(0, BATCH_SIZE, idleNow),
    );

    expect(delays[0]).toBe(OUTBOX_POLL_TIMING.ACTIVE_IDLE_MS * 2);
    expect(delays[1]).toBe(OUTBOX_POLL_TIMING.ACTIVE_IDLE_MS * 4);
    expect(delays.at(-1)).toBe(OUTBOX_POLL_TIMING.MAX_IDLE_MS);
    expect(Math.max(...delays)).toBe(OUTBOX_POLL_TIMING.MAX_IDLE_MS);
  });

  it('returns to the active cadence after new activity or a partial batch', () => {
    const schedule = new OutboxPollSchedule(START_MS);
    const idleNow = START_MS + OUTBOX_POLL_TIMING.ACTIVITY_WINDOW_MS;
    schedule.nextDelayMs(0, BATCH_SIZE, idleNow);
    schedule.nextDelayMs(0, BATCH_SIZE, idleNow);

    expect(schedule.nextDelayMs(3, BATCH_SIZE, idleNow)).toBe(
      OUTBOX_POLL_TIMING.ACTIVE_IDLE_MS,
    );
    schedule.markActivity(idleNow);
    expect(schedule.nextDelayMs(0, BATCH_SIZE, idleNow + 1)).toBe(
      OUTBOX_POLL_TIMING.ACTIVE_IDLE_MS,
    );
  });
});
