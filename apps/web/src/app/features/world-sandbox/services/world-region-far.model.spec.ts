import {
  type RegionObject,
  type RegionObjects,
  type WorldRegionSpec,
  getWorldMapLayout,
  regionChunkFrame,
} from '@covenant/shared';
import { describe, expect, it } from 'vitest';
import {
  RegionMask,
  decodeRegionCarpet,
  modelOfObject,
  planRegionFar,
  setSlotStanding,
} from './world-region-far.model';

const LAYOUT = getWorldMapLayout('atlas');
const REGION: WorldRegionSpec = { id: 'teste', originCx: 10, originCz: 20, chunksX: 2, chunksZ: 1 };
const TREE: RegionObject = {
  id: '10:20:1:1',
  kind: 'tree',
  x: 700,
  y: 5,
  z: 1_200,
  scale: 2,
  yawRad: Math.PI / 2,
  variant: 0,
};

function regionWith(objects: readonly RegionObject[]): RegionObjects {
  return {
    header: { ...REGION, mapId: 'atlas', generatorVersion: 1, count: objects.length },
    inChunk: ({ cx }) => objects.filter((object) => object.id.startsWith(`${cx}:`)),
    byId: () => null,
    contains: () => true,
  };
}

describe('planRegionFar', () => {
  it('põe a versão leve no lugar, no tamanho e no giro da árvore da lista', () => {
    const plan = planRegionFar(regionWith([TREE, { ...TREE, id: '11:20:1:1', x: 760 }]));
    const [batch] = plan.batches;
    expect(plan.batches).toHaveLength(1);
    expect(batch?.model).toBe(modelOfObject(TREE));
    expect(batch?.count).toBe(2);
    const matrix = Array.from(batch?.matrices.slice(0, 16) ?? []);
    expect(matrix.slice(12, 15)).toEqual([TREE.x, TREE.y, TREE.z]);
    expect(matrix[5]).toBe(TREE.scale);
    expect(matrix[2]).toBeCloseTo(-TREE.scale);
    expect(Array.from(batch?.meta.slice(4, 6) ?? [])).toEqual([1, 0]);
    expect(batch?.min[0]).toBeLessThan(TREE.x);
    expect(batch?.max[1]).toBeGreaterThan(TREE.y);
  });

  it('derruba e levanta só a árvore pedida; pedra não tem vaga de corte', () => {
    const plan = planRegionFar(regionWith([TREE, { ...TREE, id: '10:20:2:2', kind: 'rock' }]));
    expect([...plan.slots.keys()]).toEqual([TREE.id]);
    const slot = plan.slots.get(TREE.id);
    if (!slot) throw new Error('sem vaga');
    expect(setSlotStanding(slot, false)).toBe(true);
    expect(setSlotStanding(slot, false)).toBe(false);
    expect(slot.batch.meta[3]).toBe(0);
    expect(setSlotStanding(slot, true)).toBe(true);
  });
});

describe('RegionMask', () => {
  it('só esconde a leve aos poucos, depois que a de verdade foi desenhada', () => {
    const mask = new RegionMask(REGION);
    expect(mask.step(1_000)).toBe(false);
    mask.setDrawn([
      { cx: 11, cz: 20 },
      { cx: 99, cz: 20 },
    ]);
    expect(mask.step(225)).toBe(true);
    expect([...mask.data]).toEqual([0, 128]);
    mask.step(1_000);
    expect([...mask.data]).toEqual([0, 255]);
  });

  it('traz a leve de volta no mesmo quadro em que a de verdade sai', () => {
    const mask = new RegionMask(REGION);
    mask.setDrawn([{ cx: 10, cz: 20 }]);
    mask.step(1_000);
    mask.setDrawn([]);
    expect(mask.step(1)).toBe(true);
    expect([...mask.data]).toEqual([0, 0]);
  });
});

describe('decodeRegionCarpet', () => {
  const columns = 2 * 8 + 1;
  const rows = 8 + 1;
  const size = columns * rows;

  it('segue o relevo assado e a cor das plantas de cada ponto', () => {
    const file = new ArrayBuffer(size * 10);
    new Float32Array(file, 0, size).fill(7);
    new Uint8Array(file, size * 4).set([255, 128, 64, 255, 0, 0], 0);
    const carpet = decodeRegionCarpet(LAYOUT, REGION, file);
    const { sizeX, sizeZ } = regionChunkFrame(LAYOUT);
    expect(carpet.positions[0]).toBeCloseTo(REGION.originCx * sizeX, 1);
    expect(carpet.positions[1]).toBe(7);
    expect(carpet.positions[2]).toBeCloseTo(REGION.originCz * sizeZ, 1);
    expect(Array.from(carpet.normals.slice(0, 3), Math.abs)).toEqual([0, 1, 0]);
    expect(Array.from(carpet.colors.slice(0, 4))).toEqual([1, 0, 0, 1]);
    expect(carpet.plants[0]).toBe(4);
    expect(carpet.indices).toHaveLength((columns - 1) * (rows - 1) * 6);
    expect(Math.max(...carpet.indices)).toBe(size - 1);
  });

  it('recusa um arquivo que não bate com a região', () => {
    expect(() => decodeRegionCarpet(LAYOUT, REGION, new ArrayBuffer(12))).toThrow(/incompleto/);
  });
});
