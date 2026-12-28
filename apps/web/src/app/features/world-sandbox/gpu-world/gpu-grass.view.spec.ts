import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import type { WebGPUEngine } from '@babylonjs/core/Engines/webgpuEngine';
import { Plane } from '@babylonjs/core/Maths/math.plane';
import { Scene } from '@babylonjs/core/scene';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type GrassRing, createGrassRings } from '../services/world-grass-rings.view';
import type { InstanceBatch, TileScatter } from '../services/world-grass-scatter.model';
import { GPU_CLUMP } from './gpu-clump.model';
import { type FakeGpu, fakeGpu } from './gpu-fake.testing';
import type { GpuFrame } from './gpu-frame.model';
import { GpuGrassView } from './gpu-grass.view';

const NONE: InstanceBatch = {
  transforms: new Float32Array(0),
  tints: new Float32Array(0),
  count: 0,
};

const tufts = (count: number, x = 0): InstanceBatch => ({
  transforms: Float32Array.from(Array.from({ length: count }, () => [1, 0, 1, x, 0, 20, 0]).flat()),
  tints: new Float32Array(count * 4).fill(1),
  count,
});

function scatterOf(grass: InstanceBatch): TileScatter {
  return {
    grass,
    turf: NONE,
    flowers: NONE,
    ferns: NONE,
    lawnMat: NONE,
    clover: NONE,
    weeds: NONE,
    seedGrass: NONE,
    broadleaf: NONE,
    shafts: tufts(1),
  };
}

/** Só o que está de x = -50 a x = 50 aparece. */
const frame = {
  view: {
    planes: [new Plane(1, 0, 0, 50), new Plane(-1, 0, 0, 50)],
    eyeX: 0,
    eyeY: 2,
    eyeZ: 0,
    pxPerMeter: 900,
  },
  focusX: 0,
  focusZ: 0,
  shadowRadiusM: 60,
  previous: null,
  cameraPassId: 1,
  pyramid: {},
} as unknown as GpuFrame;

describe('GpuGrassView', () => {
  let gpu: FakeGpu;
  let engine: NullEngine;
  let scene: Scene;
  let rings: readonly GrassRing[];
  let view: GpuGrassView;

  beforeEach(() => {
    gpu = fakeGpu();
    Object.assign(gpu.device, { limits: { maxStorageBufferBindingSize: 2 ** 27 } });
    engine = new NullEngine();
    Object.assign(engine, gpu.engine);
    scene = new Scene(engine);
    rings = createGrassRings(scene, 'ultra');
    view = new GpuGrassView({
      scene,
      engine: engine as unknown as WebGPUEngine,
      cast: vi.fn(),
      removeShadow: vi.fn(),
    });
  });
  afterEach(() => {
    view.dispose();
    scene.dispose();
    engine.dispose();
  });

  const near = (): GrassRing => {
    const ring = rings.find(({ name }) => name === 'near');
    if (!ring) throw new Error('sem anel perto');
    return ring;
  };
  const groups = (): number | undefined => {
    gpu.dispatches.length = 0;
    view.encode(gpu.encoder, frame);
    return gpu.dispatches[0]?.[0];
  };

  it('leva a grama do ladrilho e deixa o que não sabe desenhar', () => {
    view.useRings(rings);
    const kept = view.take('a', near(), scatterOf(tufts(130)));
    expect(kept.grass.count).toBe(0);
    expect(kept.shafts.count).toBe(1);
    const write = gpu.writes.filter(({ label }) => label === 'grama-objetos').at(-1);
    expect(write?.bytes).toBe(2 * GPU_CLUMP.BLOCK * GPU_CLUMP.BYTES);
  });

  it('sem os anéis prontos, o ladrilho fica com os lotes de sempre', () => {
    const scatter = scatterOf(tufts(3));
    expect(view.take('a', near(), scatter)).toBe(scatter);
  });

  it('a placa só percorre os ladrilhos na tela, e o que saiu devolve o lugar', () => {
    view.useRings(rings);
    view.take('a', near(), scatterOf(tufts(130)));
    view.take('longe', near(), scatterOf(tufts(300, 500)));
    expect(groups()).toBe(2);
    view.remove('a');
    expect(groups()).toBe(0);
    view.take('b', near(), scatterOf(tufts(10)));
    const last = gpu.writes.filter(({ label }) => label === 'grama-objetos').at(-1);
    expect(last?.at).toBe(0);
    expect(groups()).toBe(1);
  });

  it('trocar o mesmo ladrilho não o conta duas vezes', () => {
    view.useRings(rings);
    view.take('a', near(), scatterOf(tufts(130)));
    view.take('a', near(), scatterOf(tufts(130)));
    expect(groups()).toBe(2);
  });
});
