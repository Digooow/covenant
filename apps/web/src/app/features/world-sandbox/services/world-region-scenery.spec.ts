import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import {
  FIXED_REGION,
  WORLD_OBJECT_RULES,
  type WorldObjectChange,
  encodeRegionObjects,
  getWorldMapLayout,
  regionChunkFrame,
} from '@covenant/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type FixedRegion, chunkSceneryOf, createFixedRegion } from './world-region-scenery';
import { packScenery, unpackScenery } from './world-scenery-pack.model';
import type { SceneryPlacement } from './world-scenery.model';

const LAYOUT = getWorldMapLayout('atlas');
const FRAME = regionChunkFrame(LAYOUT);
const CHUNK = { cx: FIXED_REGION.originCx + 1, cz: FIXED_REGION.originCz + 1 };
const TREE = {
  kind: 'tree' as const,
  x: (CHUNK.cx + 0.5) * FRAME.sizeX,
  y: 4,
  z: (CHUNK.cz + 0.5) * FRAME.sizeZ,
  scale: 1,
  yawRad: 0,
  variant: 0,
};
const GENERATED: readonly SceneryPlacement[] = [
  { ...TREE, x: TREE.x + 9 },
  { ...TREE, kind: 'flowers' },
];
const GRID = 8;
const CARPET_BYTES = (FIXED_REGION.chunksX * GRID + 1) * (FIXED_REGION.chunksZ * GRID + 1) * 10;

const kindsIn = (region: FixedRegion) =>
  unpackScenery(region.edit(CHUNK, packScenery(GENERATED))).map(({ kind }) => kind);

function serve(changes: readonly WorldObjectChange[] = []) {
  const objects = encodeRegionObjects(LAYOUT, FIXED_REGION, ({ cx, cz }) =>
    cx === CHUNK.cx && cz === CHUNK.cz ? [TREE] : [],
  );
  return vi.fn((url: string) => {
    if (url.endsWith('/objects')) return Promise.resolve(new Response(objects as BodyInit));
    if (url.endsWith('/carpet')) return Promise.resolve(new Response(new Uint8Array(CARPET_BYTES)));
    return Promise.resolve(
      new Response(JSON.stringify({ changes, nextAfter: null, serverNowMs: Date.now() })),
    );
  });
}

describe('região fixa', () => {
  let engine: NullEngine;
  let scene: Scene;

  beforeEach(() => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    engine = new NullEngine();
    scene = new Scene(engine);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    scene.dispose();
    engine.dispose();
    sessionStorage.clear();
  });

  const open = async (fetchFn: ReturnType<typeof serve>): Promise<FixedRegion> => {
    const region = createFixedRegion(scene, LAYOUT, '?regiao=fixa', fetchFn);
    if (!region) throw new Error('região desligada');
    await region.ready;
    return region;
  };

  const treeIdOf = (region: FixedRegion) => region.nearestTree(TREE.x, TREE.z)?.objectId ?? '';

  it('não existe sem o endereço pedir', () => {
    expect(createFixedRegion(scene, LAYOUT, '', serve())).toBeNull();
  });

  it('troca as árvores calculadas pelas da lista e deixa as plantas baixas', async () => {
    const region = await open(serve());
    expect(kindsIn(region)).toEqual(['flowers', 'tree']);
    const placed = unpackScenery(region.edit(CHUNK, packScenery(GENERATED)));
    expect(placed[1]?.x).toBeCloseTo(TREE.x, 1);
    const outside = packScenery(GENERATED);
    expect(region.edit({ cx: 0, cz: 0 }, outside)).toBe(outside);
    expect(scene.meshes.some((mesh) => mesh.name.startsWith('world-region-'))).toBe(true);
    region.dispose();
  });

  it('entrega árvores e pedras para quem desenha no lugar da vista de longe', async () => {
    const region = createFixedRegion(scene, LAYOUT, '?regiao=fixa', serve());
    if (!region) throw new Error('região desligada');
    const sink = { setObjects: vi.fn(), setStanding: vi.fn() };
    region.drawWith(sink);
    await region.ready;
    expect(sink.setObjects).toHaveBeenCalledTimes(1);
    const names = scene.meshes
      .map((mesh) => mesh.name)
      .filter((name) => name.startsWith('world-region-'));
    expect(names).toEqual(['world-region-tapete']);
    const objectId = treeIdOf(region);
    const nowMs = Date.now();
    region.applyChange({ objectId, cutAtMs: nowMs, regrowAtMs: nowMs + 60_000 }, nowMs);
    expect(sink.setStanding).toHaveBeenLastCalledWith(objectId, false);
    region.dispose();
  });

  it('some com a árvore cortada, avisa o pedaço e traz de volta na hora marcada', async () => {
    const region = await open(serve());
    const chunkChanged = vi.fn();
    region.onChunkChanged(chunkChanged);
    const objectId = treeIdOf(region);
    vi.useFakeTimers();
    const now = Date.now();
    region.applyChange({ objectId, cutAtMs: now, regrowAtMs: now + 1_000 }, now);
    expect(kindsIn(region)).toEqual(['flowers']);
    expect(region.nearestTree(TREE.x, TREE.z)).toBeNull();
    expect(chunkChanged).toHaveBeenCalledWith(CHUNK);
    vi.advanceTimersByTime(1_100);
    expect(kindsIn(region)).toEqual(['flowers', 'tree']);
    expect(chunkChanged).toHaveBeenCalledTimes(2);
    region.dispose();
  });

  it('entra já sabendo o que os outros cortaram e lê de novo quando a conexão volta', async () => {
    const first = await open(serve());
    const objectId = treeIdOf(first);
    first.dispose();
    const cut = { objectId, cutAtMs: Date.now(), regrowAtMs: Date.now() + 60_000 };
    const joined = await open(serve([cut]));
    expect(kindsIn(joined)).toEqual(['flowers']);
    joined.dispose();
    const late = await open(serve());
    expect(kindsIn(late)).toEqual(['flowers', 'tree']);
    late.applyChange(cut, Date.now());
    await late.resync();
    expect(kindsIn(late)).toEqual(['flowers']);
    late.dispose();
  });

  it('só oferece árvore ao alcance do machado', async () => {
    const region = await open(serve());
    const reach = WORLD_OBJECT_RULES.CUT_REACH_M;
    expect(region.nearestTree(TREE.x + reach - 0.5, TREE.z)).not.toBeNull();
    expect(region.nearestTree(TREE.x + reach + 0.5, TREE.z)).toBeNull();
    expect(region.covers(TREE.x, TREE.z)).toBe(true);
    expect(region.covers(0, 0)).toBe(false);
    region.dispose();
  });

  it('segue com o mundo de sempre quando o servidor não responde', async () => {
    const region = await open(
      vi.fn(() => Promise.resolve(new Response(null, { status: 503 }))) as ReturnType<typeof serve>,
    );
    const packed = packScenery(GENERATED);
    expect(region.contains(CHUNK)).toBe(false);
    expect(region.edit(CHUNK, packed)).toBe(packed);
    expect(
      chunkSceneryOf({ fixedRegion: region }, { key: CHUNK, scenery: [] }).kinds,
    ).toBeDefined();
    expect(console.warn).toHaveBeenCalledOnce();
    region.dispose();
  });
});
