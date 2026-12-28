import {
  type BatcherState,
  type CompletedAsyncRegion,
  remountIfFocusMoved,
} from './world-scenery-batcher.apply';

const FIELD = { minX: 0, maxX: 120, minY: 0, maxY: 4, minZ: 0, maxZ: 120 };

function mount(
  from: { x: number; y?: number; z: number },
  now: { x: number; y: number; z: number },
) {
  const state = {
    regions: new Map([['n:0:0', { bounds: FIELD }]]),
    refocusDirty: new Set<string>(),
    lastRefocusedFocus: now,
    deferredRefocus: false,
    context: { nature: { fullDetail: true, meioMaxRing: 1 } },
  } as unknown as BatcherState;
  const item = { focus: from, result: { regionKey: 'n:0:0' } } as unknown as CompletedAsyncRegion;
  remountIfFocusMoved(state, item);
  return state.refocusDirty.has('n:0:0');
}

describe('remountIfFocusMoved', () => {
  it('mounts again a region that arrives with the plants of the old place', () => {
    expect(mount({ x: 60, z: 60 }, { x: 60, y: 112, z: 60 })).toBe(true);
  });

  it('keeps a region that no plant swap touched on the way', () => {
    expect(mount({ x: 2000, y: 1, z: 2000 }, { x: 2010, y: 1, z: 2000 })).toBe(false);
  });
});
