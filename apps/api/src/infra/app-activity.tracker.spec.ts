import {
  AppActivityTracker,
  DATABASE_WARM_WINDOW_MS,
} from './app-activity.tracker';

const START_MS = 5_000_000;

describe('AppActivityTracker', () => {
  it('starts warm at boot so the first readiness probe checks the database', () => {
    const tracker = new AppActivityTracker();

    expect(tracker.isWarm()).toBe(true);
  });

  it('cools down once the warm window passes without real traffic', () => {
    const tracker = new AppActivityTracker();
    tracker.markActivity(START_MS);

    expect(tracker.isWarm(START_MS + DATABASE_WARM_WINDOW_MS - 1)).toBe(true);
    expect(tracker.isWarm(START_MS + DATABASE_WARM_WINDOW_MS)).toBe(false);
  });

  it('honours a custom window', () => {
    const tracker = new AppActivityTracker();
    tracker.markActivity(START_MS);

    expect(tracker.isWarm(START_MS + 10, 5)).toBe(false);
  });

  it('notifies listeners on activity until they unsubscribe', () => {
    const tracker = new AppActivityTracker();
    const listener = jest.fn();
    const unsubscribe = tracker.onActivity(listener);

    tracker.markActivity(START_MS);
    unsubscribe();
    tracker.markActivity(START_MS + 1);

    expect(listener).toHaveBeenCalledTimes(1);
  });
});
