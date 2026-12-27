import { describe, expect, it, vi } from 'vitest';
import type { StreamerState } from './world-chunk-streamer.model';
import { type ChunkKey, chunkId } from './world-hex-chunk.model';
import { followFixedRegion } from './world-region-chunks';

describe('followFixedRegion', () => {
  it('refaz as plantas e os colisores do pedaço montado quando uma árvore muda', () => {
    const key: ChunkKey = { cx: 60, cz: 50 };
    const chunk = {
      packed: 'antes',
      nearActive: true,
      hasSceneryColliders: true,
      solidPlacements: [],
    };
    const listeners: ((chunk: ChunkKey) => void)[] = [];
    const setChunk = vi.fn();
    const state = {
      context: {
        fixedRegion: {
          edit: () => 'depois',
          onChunkChanged: (listener: (chunk: ChunkKey) => void) => listeners.push(listener),
        },
      },
      loaded: new Map([[chunkId(key), chunk]]),
      batcher: { setChunk },
    } as unknown as StreamerState;
    followFixedRegion(state);
    listeners[0]?.(key);
    expect(setChunk).toHaveBeenCalledExactlyOnceWith(chunkId(key), key, 'depois', true);
    expect(chunk).toMatchObject({ packed: 'depois', hasSceneryColliders: false });
    listeners[0]?.({ cx: 1, cz: 1 });
    expect(setChunk).toHaveBeenCalledOnce();
  });

  it('não faz nada com a região desligada', () => {
    expect(() =>
      followFixedRegion({ context: { fixedRegion: null } } as unknown as StreamerState),
    ).not.toThrow();
  });
});
