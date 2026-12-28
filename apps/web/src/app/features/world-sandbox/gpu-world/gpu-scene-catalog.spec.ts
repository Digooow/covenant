import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { Scene } from '@babylonjs/core/scene';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NATURE_KIT_CATALOG } from '../services/world-nature-kit.catalog';
import type { NatureKit, NatureKitTemplates } from '../services/world-nature-kit.util';
import { SCENERY_KINDS } from '../services/world-scenery.model';
import { buildGpuCatalog } from './gpu-scene-catalog';

describe('buildGpuCatalog', () => {
  let engine: NullEngine;
  let scene: Scene;

  beforeEach(() => {
    engine = new NullEngine();
    scene = new Scene(engine);
  });
  afterEach(() => {
    scene.dispose();
    engine.dispose();
  });

  const ball = (segments: number, name = `bola-${segments}`) =>
    MeshBuilder.CreateSphere(name, { segments, diameter: 10 }, scene);

  /** Um modelo só por tipo, com perto, meio e longe. */
  function kit(): NatureKit {
    const group = (segments: number) => {
      const mesh = ball(segments);
      return Object.fromEntries(
        SCENERY_KINDS.map((kind) => [kind, NATURE_KIT_CATALOG[kind].map(() => mesh)]),
      ) as unknown as NatureKitTemplates;
    };
    return { ...group(16), close: group(32), lod: group(4) };
  }

  it('junta todas as versões do modelo, da cheia para a leve, sem repetir malha', () => {
    const light = ball(1, 'casca');
    const catalog = buildGpuCatalog(kit(), () => [light]);
    const tree = catalog.models[catalog.modelOf('tree', 0)];
    const triangles = tree?.levels.map(({ slot }) => catalog.slots[slot]?.template.name);
    expect(triangles).toEqual(['bola-32', 'bola-16', 'bola-4', 'casca']);
    expect(tree?.levels.at(-1)?.minPx).toBe(0);
    expect(tree?.radius).toBeGreaterThan(5);
  });

  it('árvore e pedra fazem sombra com a versão de longe; capim não', () => {
    const catalog = buildGpuCatalog(kit(), () => []);
    const tree = catalog.models[catalog.modelOf('tree', 1)];
    const shadow = catalog.slots[tree?.shadowSlot ?? -1];
    expect(shadow).toMatchObject({ shadowOnly: true });
    expect(shadow?.template.name).toBe('bola-4');
    expect(catalog.models[catalog.modelOf('grass', 0)]?.shadowSlot).toBeNull();
  });

  it('só o miúdo tem alcance e só pedra tem tamanho mínimo', () => {
    const catalog = buildGpuCatalog(kit(), () => []);
    const specOf = (kind: 'pebbles' | 'tree' | 'grass') => catalog.models[catalog.modelOf(kind, 0)];
    expect(specOf('grass')?.maxDistanceM).toBe(210);
    expect(specOf('tree')?.maxDistanceM).toBe(Number.POSITIVE_INFINITY);
    expect(specOf('pebbles')?.minPx).toBeGreaterThan(0);
    expect(specOf('tree')?.minPx).toBe(0);
  });

  it('um desenho por parte de cada malha', () => {
    const catalog = buildGpuCatalog(kit(), () => []);
    expect(catalog.draws).toHaveLength(catalog.slots.length);
    expect(catalog.draws.every((draw) => draw.indexCount > 0)).toBe(true);
    expect(catalog.slotCount).toBe(catalog.slots.length);
  });
});
