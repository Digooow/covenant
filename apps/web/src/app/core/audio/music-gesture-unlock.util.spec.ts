import { DocumentGestureUnlock } from './music-gesture-unlock.util';

describe('DocumentGestureUnlock', () => {
  it('listens for click and keydown once and stops after unbind', () => {
    const onGesture = vi.fn();
    const unlock = new DocumentGestureUnlock(document, onGesture);

    unlock.bind();
    unlock.bind();
    document.dispatchEvent(new Event('click'));
    document.dispatchEvent(new Event('keydown'));

    expect(unlock.isBound).toBe(true);
    expect(onGesture).toHaveBeenCalledTimes(2);

    unlock.unbind();
    unlock.unbind();
    document.dispatchEvent(new Event('click'));

    expect(unlock.isBound).toBe(false);
    expect(onGesture).toHaveBeenCalledTimes(2);
  });
});
