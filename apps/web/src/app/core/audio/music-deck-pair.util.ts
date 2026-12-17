import type { AudioDeckHandle, AudioElementFactory } from './music-crossfade.util';

export type MusicDeckIndex = 0 | 1;

export class MusicDeckPair {
  private readonly decks: [AudioDeckHandle | null, AudioDeckHandle | null] = [null, null];
  private readonly endedHandlers: readonly [() => void, () => void];

  constructor(
    private readonly createDeck: AudioElementFactory,
    onDeckEnded: (index: MusicDeckIndex) => void,
  ) {
    this.endedHandlers = [() => onDeckEnded(0), () => onDeckEnded(1)];
  }

  get(index: MusicDeckIndex): AudioDeckHandle | null {
    return this.decks[index];
  }

  ensure(index: MusicDeckIndex): AudioDeckHandle | null {
    if (!this.decks[index]) {
      const created = this.createDeck();
      if (created) {
        created.addEventListener?.('ended', this.endedHandlers[index]);
        this.decks[index] = created;
      }
    }
    return this.decks[index];
  }

  silenceAll(): void {
    for (const deck of this.decks) {
      if (deck) {
        deck.pause();
        deck.volume = 0;
      }
    }
  }

  disposeAll(): void {
    this.dispose(0);
    this.dispose(1);
  }

  private dispose(index: MusicDeckIndex): void {
    const deck = this.decks[index];
    if (!deck) return;
    deck.removeEventListener?.('ended', this.endedHandlers[index]);
    deck.pause();
    deck.src = '';
    this.decks[index] = null;
  }
}
