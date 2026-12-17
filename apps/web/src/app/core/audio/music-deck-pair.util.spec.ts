import { createMockAudioFactory } from './game-audio-test.spec-helper';
import { MusicDeckPair } from './music-deck-pair.util';

describe('MusicDeckPair', () => {
  it('creates each deck lazily once and routes its ended event by index', () => {
    const { factory, created } = createMockAudioFactory();
    const onEnded = vi.fn();
    const pair = new MusicDeckPair(factory, onEnded);

    expect(pair.get(1)).toBeNull();
    const deck = pair.ensure(1);
    expect(pair.ensure(1)).toBe(deck);
    expect(created).toHaveLength(1);

    created[0]?.triggerEnded();
    expect(onEnded).toHaveBeenCalledWith(1);
  });

  it('returns null when the factory cannot create a deck', () => {
    const pair = new MusicDeckPair(() => null, vi.fn());

    expect(pair.ensure(0)).toBeNull();
  });

  it('silences every deck and disposes them without firing ended again', () => {
    const { factory, created } = createMockAudioFactory();
    const onEnded = vi.fn();
    const pair = new MusicDeckPair(factory, onEnded);
    pair.ensure(0);
    pair.ensure(1);

    pair.silenceAll();
    expect(created.every((deck) => deck.volume === 0 && deck.pauseCalls === 1)).toBe(true);

    pair.disposeAll();
    created[0]?.triggerEnded();
    expect(onEnded).not.toHaveBeenCalled();
    expect(created.every((deck) => deck.src === '')).toBe(true);
    expect(pair.get(0)).toBeNull();
  });
});
