import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { Scene } from '@babylonjs/core/scene';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { appendBladeLods } from '../services/world-grass-blade-lod.model';
import { bladeClumpGeometry } from '../services/world-grass-geometry.model';
import { createGrassRings } from '../services/world-grass-rings.view';
import { buildGrassCatalog, thinBlades, wholeClump } from './gpu-grass-levels';

function clump(blades: number, segments: number): VertexData {
  const { positions, normals, uvs, pivots, indices } = bladeClumpGeometry(blades, 1, segments);
  return Object.assign(new VertexData(), { positions, normals, uvs, uvs2: pivots, indices });
}

const widthOf = ({ positions }: VertexData, vertex: number) =>
  Math.hypot(
    (positions?.[vertex * 3] ?? 0) - (positions?.[vertex * 3 + 3] ?? 0),
    (positions?.[vertex * 3 + 2] ?? 0) - (positions?.[vertex * 3 + 5] ?? 0),
  );

describe('thinBlades', () => {
  it('metade das lâminas com o dobro da largura cobre a mesma área', () => {
    const full = clump(8, 2);
    const half = thinBlades(full, 2);
    expect(half.indices).toHaveLength(4 * 3);
    expect(widthOf(half, 0)).toBeCloseTo(widthOf(full, 0) * 2);
    expect(half.uvs2).toHaveLength(4 * 3 * 2);
  });

  it('sem eixo por lâmina, a malha fica como está', () => {
    const plain = new VertexData();
    plain.positions = [0, 0, 0];
    expect(thinBlades(plain, 4)).toBe(plain);
  });
});

describe('wholeClump', () => {
  it('tira do buffer as versões de longe dos setores', () => {
    const geometry = bladeClumpGeometry(6, 1, 2);
    const vertices = geometry.positions.length / 3;
    const triangles = geometry.indices.length / 3;
    const bladeLods = appendBladeLods(geometry, 5);
    const { positions, normals, uvs, pivots, indices } = geometry;
    const data = Object.assign(new VertexData(), {
      positions,
      normals,
      uvs,
      uvs2: pivots,
      indices,
    });
    const whole = wholeClump({ data, bladeLods });
    expect(whole.indices).toHaveLength(triangles * 3);
    expect(whole.positions).toHaveLength(vertices * 3);
    expect(whole.uvs2).toHaveLength(vertices * 2);
  });
});

describe('buildGrassCatalog', () => {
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

  it('a grama ganha três versões, da cheia para a de poucas lâminas', () => {
    const rings = createGrassRings(scene, 'ultra');
    const catalog = buildGrassCatalog(scene, rings);
    for (const ring of rings) {
      const grass = catalog.models[catalog.kindOf(ring, 'grass', 0)];
      expect(grass?.levels).toHaveLength(3);
      const triangles = grass?.levels.map(
        ({ slot }) => catalog.slots[slot]?.kit.data.indices?.length,
      );
      expect([...(triangles ?? [])].sort((a, b) => (b ?? 0) - (a ?? 0))).toEqual(triangles);
      expect(grass?.levels.at(-1)?.minPx).toBe(0);
    }
  });

  it('raio de luz fica de fora e cada espécie de flor tem o tipo dela', () => {
    const rings = createGrassRings(scene, 'ultra');
    const catalog = buildGrassCatalog(scene, rings);
    const near = rings.find((ring) => ring.speciesFlowerKits);
    if (!near) throw new Error('sem anel perto');
    expect(catalog.layersOf(near)).not.toContain('shafts');
    expect(catalog.layersOf(near)).toContain('flowers');
    const kinds = near.speciesFlowerKits?.map((_, species) =>
      catalog.kindOf(near, 'flowers', species),
    );
    expect(new Set(kinds).size).toBe(near.speciesFlowerKits?.length);
    expect(catalog.kindOf(near, 'flowers', 99)).toBe(kinds?.at(-1));
  });
});
