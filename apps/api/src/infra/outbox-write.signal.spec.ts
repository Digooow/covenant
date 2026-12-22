import { OutboxWriteSignal } from './outbox-write.signal';

describe('OutboxWriteSignal', () => {
  it('notifies listeners until they unsubscribe', () => {
    const signal = new OutboxWriteSignal();
    const listener = jest.fn();
    const unsubscribe = signal.onWrite(listener);

    signal.notify();
    unsubscribe();
    signal.notify();

    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('does nothing without listeners', () => {
    expect(() => new OutboxWriteSignal().notify()).not.toThrow();
  });
});
