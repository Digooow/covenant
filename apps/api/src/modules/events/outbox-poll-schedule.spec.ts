import { OUTBOX_POLL_TIMING, OutboxPollSchedule } from './outbox-poll-schedule';

const BATCH_SIZE = 25;
const START_MS = 1_000_000;

function drainUntilDormant(
  schedule: OutboxPollSchedule,
  nowMs: number,
): number {
  let idlePollingMs = 0;
  let delay = schedule.nextDelayMs(0, BATCH_SIZE, nowMs);
  while (delay !== null) {
    idlePollingMs += delay;
    delay = schedule.nextDelayMs(0, BATCH_SIZE, nowMs);
  }
  return idlePollingMs;
}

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

  it('backs off exponentially once traffic stops, then goes dormant', () => {
    const schedule = new OutboxPollSchedule(START_MS);
    const idleNow = START_MS + OUTBOX_POLL_TIMING.ACTIVITY_WINDOW_MS;
    const delays = Array.from({ length: 12 }, () =>
      schedule.nextDelayMs(0, BATCH_SIZE, idleNow),
    );
    const pollingDelays = delays.filter(
      (delay): delay is number => delay !== null,
    );

    expect(delays[0]).toBe(OUTBOX_POLL_TIMING.ACTIVE_IDLE_MS * 2);
    expect(delays[1]).toBe(OUTBOX_POLL_TIMING.ACTIVE_IDLE_MS * 4);
    expect(delays.at(-1)).toBeNull();
    expect(Math.max(...pollingDelays)).toBeLessThanOrEqual(
      OUTBOX_POLL_TIMING.DORMANT_AFTER_IDLE_MS,
    );
  });

  it('keeps polling long enough to drain retries and expired leases before sleeping', () => {
    const schedule = new OutboxPollSchedule(START_MS);
    const idleNow = START_MS + OUTBOX_POLL_TIMING.ACTIVITY_WINDOW_MS;
    const idlePollingMs = drainUntilDormant(schedule, idleNow);
    const maxRetryBackoffMs = 60_000;
    const leaseMs = 60_000;

    expect(idlePollingMs).toBeGreaterThan(maxRetryBackoffMs + leaseMs);
  });

  it('wakes from dormancy at the active cadence after new activity', () => {
    const schedule = new OutboxPollSchedule(START_MS);
    const idleNow = START_MS + OUTBOX_POLL_TIMING.ACTIVITY_WINDOW_MS;
    drainUntilDormant(schedule, idleNow);

    schedule.markActivity(idleNow);

    expect(schedule.nextDelayMs(0, BATCH_SIZE, idleNow + 1)).toBe(
      OUTBOX_POLL_TIMING.ACTIVE_IDLE_MS,
    );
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

  it('keeps the boot probe pending only until activity or its first answer', () => {
    const schedule = new OutboxPollSchedule(START_MS);
    expect(schedule.isBootProbePending()).toBe(true);
    schedule.markActivity(START_MS + 1);
    expect(schedule.isBootProbePending()).toBe(false);

    const answered = new OutboxPollSchedule(START_MS);
    answered.endBootProbe();
    expect(answered.isBootProbePending()).toBe(false);
  });
});
