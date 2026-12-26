import type { LoadedChunk } from './world-chunk-assembly';
import type { NatureKit } from './world-nature-kit.util';
import { refitSceneryColliders } from './world-scenery-collider-refit';
import { packScenery } from './world-scenery-pack.model';
import { SCENERY_KINDS, type SceneryKind } from './world-scenery.model';

function chunk(hasSceneryColliders: boolean): LoadedChunk {
  return {
    key: { cx: 0, cz: 0 },
    ground: [],
    heightField: {} as LoadedChunk['heightField'],
    packed: packScenery([]),
    colliders: [],
    nearActive: hasSceneryColliders,
    hasSceneryColliders,
  };
}

describe('refitSceneryColliders', () => {
  it('pede para os pedaços com colisor refazerem com os modelos novos', () => {
    const kit = Object.fromEntries(SCENERY_KINDS.map((kind) => [kind, []])) as unknown as Record<
      SceneryKind,
      []
    > as NatureKit;
    const near = chunk(true);
    const far = chunk(false);
    const loaded = new Map([
      ['0:0', near],
      ['5:5', far],
    ]);
    expect(refitSceneryColliders({ loaded }, kit)).toBe(1);
    expect(near.hasSceneryColliders).toBe(false);
    expect(far.hasSceneryColliders).toBe(false);
  });
});
