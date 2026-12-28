import { type RegionObject, type RegionObjects, isInsideRegion } from '@covenant/shared';
import { describe, expect, it, vi } from 'vitest';
import type { NatureKit } from '../services/world-nature-kit.util';
import type { SceneryPlacement } from '../services/world-scenery.model';
import type { GpuObjectInput } from './gpu-object.model';
import { GpuSceneryStore, type GpuSceneryWorld } from './gpu-scenery.batcher';

const HEADER = {
  id: 'teste',
  originCx: 0,
  originCz: 0,
  chunksX: 2,
  chunksZ: 1,
  mapId: 'm',
  generatorVersion: 1,
  count: 2,
};

const tree = (id: string, x: number): RegionObject => ({
  id,
  kind: 'tree',
  x,
  y: 0,
  z: 0,
  scale: 1,
  yawRad: 0,
  variant: 0,
});
const TREES = [tree('0:0:100:100', 1), tree('0:0:200:100', 2)];

const REGION: RegionObjects = {
  header: HEADER,
  inChunk: ({ cx, cz }) => (cx === 0 && cz === 0 ? TREES : []),
  byId: () => null,
  contains: (chunk) => isInsideRegion(HEADER, chunk),
};

const placement = (kind: SceneryPlacement['kind'], x: number): SceneryPlacement => ({
  kind,
  x,
  y: 0,
  z: 0,
  scale: 1,
  yawRad: 0,
  variant: 0,
});

function setup() {
  const pages = new Map<string, readonly GpuObjectInput[]>();
  const setModel = vi.fn();
  let catalog: GpuSceneryWorld['catalog'] = null;
  const world: GpuSceneryWorld = {
    pages: {
      put: (id, objects) => {
        pages.set(id, objects);
      },
      remove: (id) => {
        pages.delete(id);
      },
      setModel,
    },
    get catalog() {
      return catalog;
    },
    useNature: () => {
      catalog = { modelOf: (kind) => (kind === 'tree' ? 3 : 8) };
    },
    setFocus: vi.fn(),
  };
  const store = new GpuSceneryStore(world);
  let kit: NatureKit | null = null;
  const batcher = store.createBatcher(() => kit);
  return {
    pages,
    setModel,
    store,
    batcher,
    world,
    arrive: () => {
      kit = {} as NatureKit;
      batcher.markAllDirty();
    },
  };
}

describe('GpuSceneryStore', () => {
  it('espera os modelos e então grava o que já tinha chegado', () => {
    const { batcher, pages, arrive } = setup();
    batcher.setChunk('5:5', { cx: 5, cz: 5 }, [placement('tree', 1), placement('grass', 2)], true);
    batcher.markAllDirty();
    expect(pages.size).toBe(0);
    expect(batcher.isChunkDrawn('5:5')).toBe(false);
    expect([...batcher.drawnChunks()]).toEqual([]);
    arrive();
    expect(pages.get('5:5')?.map((object) => object.model)).toEqual([3, 8]);
    expect(batcher.isChunkDrawn('5:5')).toBe(true);
    expect([...batcher.drawnChunks()]).toEqual([{ cx: 5, cz: 5 }]);
    expect(batcher.objectCount()).toBe(2);
  });

  it('dentro da região, a árvore vem só da lista fixa e o capim do pedaço', () => {
    const { batcher, pages, store, arrive } = setup();
    arrive();
    store.setObjects(REGION, () => true);
    batcher.setChunk('0:0', { cx: 0, cz: 0 }, [placement('tree', 1), placement('grass', 2)], true);
    expect(pages.get('0:0')).toHaveLength(1);
    expect(pages.get('regiao:0:0')).toHaveLength(2);
  });

  it('árvore cortada some da lista e volta no mesmo lugar', () => {
    const { store, setModel, arrive } = setup();
    store.setStanding('0:0:200:100', false);
    expect(setModel).not.toHaveBeenCalled();
    store.setObjects(REGION, (id) => id !== '0:0:100:100');
    arrive();
    expect(setModel.mock.calls).toEqual([['regiao:0:0', 0, null]]);
    store.setStanding('0:0:200:100', false);
    store.setStanding('0:0:200:100', true);
    store.setStanding('0:0:999:999', false);
    expect(setModel.mock.calls.slice(1)).toEqual([
      ['regiao:0:0', 1, null],
      ['regiao:0:0', 1, 3],
    ]);
  });

  it('pedaço que sai leva a página e muda a versão', () => {
    const { batcher, pages, world, arrive } = setup();
    arrive();
    batcher.setChunk('5:5', { cx: 5, cz: 5 }, [placement('tree', 1)], false);
    const before = batcher.drawnVersion();
    batcher.removeChunk('5:5');
    batcher.removeChunk('5:5');
    expect(pages.size).toBe(0);
    expect(batcher.objectCount()).toBe(0);
    expect(batcher.drawnVersion()).toBe(before + 1);
    expect(batcher.setFocus(1, 2)).toBe(false);
    expect(world.setFocus).toHaveBeenCalledWith(1, 2);
  });

  it('os troncos continuam disponíveis para a câmera e a física', () => {
    const { batcher, arrive } = setup();
    arrive();
    batcher.setChunk('5:5', { cx: 5, cz: 5 }, [placement('tree', 1), placement('grass', 2)], true);
    expect(batcher.chunkPlacements({ cx: 5, cz: 5 })).toHaveLength(1);
    expect(batcher.chunkPlacements({ cx: 6, cz: 5 })).toBeUndefined();
    expect([batcher.pendingCount(), batcher.flush(1), batcher.flushSync?.(1)]).toEqual([0, 0, 0]);
    batcher.dispose();
  });
});
