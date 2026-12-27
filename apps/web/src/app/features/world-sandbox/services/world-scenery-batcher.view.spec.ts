import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { Scene } from '@babylonjs/core/scene';
import { describe, expect, it } from 'vitest';
import { createWorldSceneryBatcher } from './world-scenery-batcher.view';
import type { NatureKit, NatureKitTemplates } from './world-nature-kit.util';
import { packScenery } from './world-scenery-pack.model';
import { SCENERY_KINDS, type SceneryKind, type SceneryPlacement } from './world-scenery.model';
import { createSceneryTemplates } from './world-scenery.view';

const ROCK: SceneryPlacement = {
  kind: 'rock',
  x: 10,
  y: 0,
  z: 10,
  scale: 1,
  yawRad: 0,
  variant: 0,
};

function kitGroup(template: Mesh): NatureKitTemplates {
  const group = {} as Record<SceneryKind, readonly Mesh[]>;
  for (const kind of SCENERY_KINDS) group[kind] = [template];
  return group;
}

/** Posição X de cada árvore desenhada com o modelo dado (o lote usa o buffer do modelo). */
function treeXsOf(scene: Scene, template: Mesh): number[] {
  const model = template.getVertexBuffer('position')?.getBuffer();
  return scene.meshes
    .filter(
      (mesh): mesh is Mesh =>
        mesh instanceof Mesh && mesh !== template && mesh.isEnabled() && mesh.layerMask !== 0,
    )
    .filter((mesh) => mesh.thinInstanceCount > 0)
    .filter((mesh) => mesh.getVertexBuffer('position')?.getBuffer() === model)
    .flatMap((mesh) => mesh.thinInstanceGetWorldMatrices().map((matrix) => matrix.m[12] ?? 0))
    .map((x) => Math.round(x));
}

function drawnRocks(scene: Scene): number {
  return scene.meshes
    .filter((mesh): mesh is Mesh => mesh instanceof Mesh && mesh.isEnabled() && mesh.isVisible)
    .reduce((sum, mesh) => sum + mesh.thinInstanceCount, 0);
}

describe('world-scenery-batcher.view', () => {
  it('keeps drawing a chunk in its old region until the new region is built', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const batcher = createWorldSceneryBatcher({
      scene,
      templates: createSceneryTemplates(scene),
      cast: () => undefined,
      nature: null,
    });
    batcher.setFocus(0, 0);
    batcher.setChunk('0:0', { cx: 0, cz: 0 }, [ROCK], true);
    batcher.flush(8);
    expect(drawnRocks(scene)).toBe(1);

    batcher.setFocus(300, 0);
    batcher.setChunkNear('0:0', false);
    for (let frame = 0; frame < 4; frame += 1) {
      batcher.flush(1);
      expect(drawnRocks(scene)).toBeGreaterThanOrEqual(1);
    }
    batcher.flush(8);
    expect(drawnRocks(scene)).toBe(1);
    scene.dispose();
    engine.dispose();
  });

  it('gives each region its own instance buffer while sharing the model on the GPU', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const templates = createSceneryTemplates(scene);
    const batcher = createWorldSceneryBatcher({
      scene,
      templates,
      cast: () => undefined,
      nature: null,
    });
    batcher.setFocus(0, 0);
    batcher.setChunk('0:0', { cx: 0, cz: 0 }, [ROCK], true);
    batcher.setChunk('9:9', { cx: 9, cz: 9 }, [{ ...ROCK, x: 700 }], false);
    batcher.flush(8);
    const batches = scene.meshes.filter(
      (mesh): mesh is Mesh => mesh instanceof Mesh && mesh.thinInstanceCount > 0,
    );
    expect(batches).toHaveLength(2);
    const [first, second] = batches as [Mesh, Mesh];
    expect(first.getVertexBuffer('world0')).not.toBe(second.getVertexBuffer('world0'));
    const rock = templates.rocks[0] as Mesh;
    expect(first.getVertexBuffer('position')?.getBuffer()).toBe(
      rock.getVertexBuffer('position')?.getBuffer(),
    );
    batcher.dispose();
    expect(rock.getVertexBuffer('position')?.getWrapperBuffer().isDisposed).toBe(false);
    expect(rock.geometry?.getIndexBuffer()?.references).toBeGreaterThan(0);
    scene.dispose();
    engine.dispose();
  });

  it('draws each tree with the mesh its size on screen needs when full detail is on', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const close = CreateBox('close-tree', { height: 10 }, scene);
    const meio = CreateBox('meio-tree', { height: 10 }, scene);
    const far = CreateBox('far-tree', { height: 10 }, scene);
    const nature: NatureKit = {
      ...kitGroup(meio),
      close: kitGroup(close),
      lod: kitGroup(far),
      meioMaxRing: 1,
      fullDetail: true,
    };
    const batcher = createWorldSceneryBatcher({
      scene,
      templates: createSceneryTemplates(scene),
      cast: () => undefined,
      nature,
    });
    const tree: SceneryPlacement = { ...ROCK, kind: 'tree' };
    batcher.setChunk(
      '0:0',
      { cx: 0, cz: 0 },
      [
        { ...tree, x: 10, z: 0 },
        { ...tree, kind: 'grass', scale: 0.1, x: 40, z: 0 },
        { ...tree, x: 90, z: 0 },
        { ...tree, x: 240, z: 0 },
      ],
      true,
    );
    batcher.setFocus(0, 0);
    batcher.flush(8);
    expect(treeXsOf(scene, close)).toEqual([10]);
    // O capim de 1 m a 40 m já usa a versão do meio; a árvore de 10 m em 90 m também; 240 m usa far.
    expect(treeXsOf(scene, meio)).toEqual([40, 90]);
    expect(treeXsOf(scene, far)).toEqual([240]);
    scene.dispose();
    engine.dispose();
  });

  it('reports a chunk as drawn only once its region is built, and not after removal', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const batcher = createWorldSceneryBatcher({
      scene,
      templates: createSceneryTemplates(scene),
      cast: () => undefined,
      nature: null,
    });
    batcher.setChunk('0:0', { cx: 0, cz: 0 }, [ROCK], true);
    expect([...batcher.drawnChunks()]).toEqual([]);
    const before = batcher.drawnVersion();
    batcher.flush(8);
    expect([...batcher.drawnChunks()]).toEqual([{ cx: 0, cz: 0 }]);
    expect(batcher.drawnVersion()).toBeGreaterThan(before);
    const drawn = batcher.drawnVersion();
    batcher.removeChunk('0:0');
    expect([...batcher.drawnChunks()]).toEqual([]);
    expect(batcher.drawnVersion()).toBeGreaterThan(drawn);
    scene.dispose();
    engine.dispose();
  });

  it('builds new structural chunks before cosmetic refocus LOD updates', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const close = CreateBox('close-tree-prio', { height: 10 }, scene);
    const meio = CreateBox('meio-tree-prio', { height: 10 }, scene);
    const far = CreateBox('far-tree-prio', { height: 10 }, scene);
    const nature: NatureKit = {
      ...kitGroup(meio),
      close: kitGroup(close),
      lod: kitGroup(far),
      meioMaxRing: 1,
      fullDetail: true,
    };
    const batcher = createWorldSceneryBatcher({
      scene,
      templates: createSceneryTemplates(scene),
      cast: () => undefined,
      nature,
    });
    const tree: SceneryPlacement = { ...ROCK, kind: 'tree', x: 60, z: 0 };
    batcher.setChunk('0:0', { cx: 0, cz: 0 }, [tree], true);
    batcher.setFocus(0, 0);
    batcher.flush(8);
    // Dispara refocus na região já desenhada (árvore em x=60 cruza perto->meio ao andar).
    batcher.setFocus(20, 0);
    expect(batcher.pendingCount()).toBe(0);
    // Novo chunk estrutural entra e deve ser desenhado antes do refocus.
    batcher.setChunk('9:9', { cx: 9, cz: 9 }, [{ ...ROCK, x: 700, z: 0 }], false);
    expect(batcher.pendingCount()).toBe(1);
    expect(batcher.flush(1)).toBe(1);
    expect(batcher.isChunkDrawn('9:9')).toBe(true);
    expect(batcher.pendingCount()).toBe(0);
    scene.dispose();
    engine.dispose();
  });

  it('culls only tiny ground props far away (on the ground) while keeping trees rendered', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const batcher = createWorldSceneryBatcher({
      scene,
      templates: createSceneryTemplates(scene),
      cast: () => undefined,
      nature: null,
    });
    batcher.setFocus(0, 0);
    batcher.setChunk(
      '4:0',
      { cx: 4, cz: 0 },
      [
        { ...ROCK, kind: 'pebbles', x: 210, z: 0 },
        { ...ROCK, kind: 'flowers', x: 340, z: 10 },
        { ...ROCK, kind: 'tree', x: 340, z: 20 },
      ],
      false,
    );
    batcher.flush(8);
    // Pedrinhas saem além de ~180 m e flores além de ~300 m; a árvore (tronco + copa) fica.
    expect(drawnRocks(scene)).toBe(2);
    scene.dispose();
    engine.dispose();
  });

  it('accepts PackedScenery directly, skips refocus in fast flight, and flushes closest region first', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const batcher = createWorldSceneryBatcher({
      scene,
      templates: createSceneryTemplates(scene),
      cast: () => undefined,
      nature: null,
    });
    batcher.setFocus(0, 0);
    const packed = packScenery([
      { ...ROCK, kind: 'tree', x: 700, z: 0 },
      { ...ROCK, kind: 'pebbles', x: 10, z: 0 },
    ]);
    batcher.setChunk('10:0', { cx: 10, cz: 0 }, packed, false);
    batcher.setChunk('0:0', { cx: 0, cz: 0 }, [ROCK], false);
    expect(batcher.flush(1)).toBe(1);
    expect(batcher.isChunkDrawn('0:0')).toBe(true);
    expect(batcher.isChunkDrawn('10:0')).toBe(false);
    expect(batcher.chunkPlacements({ cx: 10, cz: 0 })?.map((p) => p.kind)).toEqual(['tree']);
    expect(batcher.setFocus(500, 0, true)).toBe(false);
    // Ao sair do voo rápido, deve agendar refocus das regiões existentes.
    expect(batcher.setFocus(500, 0, false)).toBe(true);
    scene.dispose();
    engine.dispose();
  });

  it('keeps trees, ferns and bushes below when flying high; shadow proxy leaves with altitude', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const close = CreateBox('close-sh', { height: 10 }, scene);
    const meio = CreateBox('meio-sh', { height: 10 }, scene);
    const far = CreateBox('far-sh', { height: 10 }, scene);
    const nature: NatureKit = {
      ...kitGroup(meio),
      close: kitGroup(close),
      lod: kitGroup(far),
      meioMaxRing: 1,
      fullDetail: true,
    };
    const casters: Mesh[] = [];
    const batcher = createWorldSceneryBatcher({
      scene,
      templates: createSceneryTemplates(scene),
      cast: (mesh) => casters.push(mesh as Mesh),
      nature,
    });
    batcher.setFocus(0, 0, false, 0);
    batcher.setChunk(
      '0:0',
      { cx: 0, cz: 0 },
      [
        { ...ROCK, kind: 'tree', x: 10, y: 0, z: 0 },
        { ...ROCK, kind: 'fern', x: 10, y: 0, z: 5 },
        { ...ROCK, kind: 'bush', x: 10, y: 0, z: 10 },
      ],
      true,
    );
    batcher.flush(8);
    expect(casters).toHaveLength(1);
    expect(casters[0]?.name).toContain('world-scenery-shadow-');
    expect(casters[0]?.layerMask).toBe(0);
    expect(casters[0]?.getVertexBuffer('position')?.getBuffer()).toBe(
      far.getVertexBuffer('position')?.getBuffer(),
    );

    // Subindo a 210 m: a distância é medida no chão, então nada troca nem some (pedido do
    // Rodrigo, 2026-12-26); só o shadow proxy sai, porque a sombra desliga no alto.
    batcher.setFocus(0, 0, false, 210);
    batcher.flush(8);
    expect(treeXsOf(scene, far).filter((x) => x === 10)).toHaveLength(0);
    expect(treeXsOf(scene, close).filter((x) => x === 10)).toHaveLength(3);
    expect(drawnRocks(scene)).toBe(3);
    scene.dispose();
    engine.dispose();
  });

  it('reuses the GPU matrix buffer when rebuilding a region within capacity (MEL-90)', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const batcher = createWorldSceneryBatcher({
      scene,
      templates: createSceneryTemplates(scene),
      cast: () => undefined,
      nature: null,
    });
    batcher.setFocus(0, 0);
    batcher.setChunk('0:0', { cx: 0, cz: 0 }, [ROCK, { ...ROCK, x: 12 }], true);
    batcher.flush(4);
    const firstBatch = scene.meshes.find(
      (mesh): mesh is Mesh => mesh instanceof Mesh && mesh.thinInstanceCount === 2,
    );
    const firstBuffer = firstBatch?.getVertexBuffer('world0')?.getWrapperBuffer();
    expect(firstBuffer).toBeDefined();

    batcher.setChunk('0:0', { cx: 0, cz: 0 }, [ROCK, { ...ROCK, x: 14 }, { ...ROCK, x: 16 }], true);
    batcher.flush(4);
    expect(firstBatch?.thinInstanceCount).toBe(3);
    expect(firstBatch?.getVertexBuffer('world0')?.getWrapperBuffer()).toBe(firstBuffer);
    scene.dispose();
    engine.dispose();
  });
});
