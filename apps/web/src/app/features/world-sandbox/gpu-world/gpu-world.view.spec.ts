import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { RenderTargetWrapper } from '@babylonjs/core/Engines/renderTargetWrapper';
import type { WebGPUEngine } from '@babylonjs/core/Engines/webgpuEngine';
import type { InternalTexture } from '@babylonjs/core/Materials/Textures/internalTexture';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { Scene } from '@babylonjs/core/scene';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NATURE_KIT_CATALOG } from '../services/world-nature-kit.catalog';
import type { NatureKit } from '../services/world-nature-kit.util';
import { SCENERY_KINDS } from '../services/world-scenery.model';
import { fakeGpu } from './gpu-fake.testing';
import { GpuSceneryView } from './gpu-scenery.view';
import { GpuWorldView } from './gpu-world.view';

const TREE_HEIGHT_M = 10;

describe('GpuWorldView', () => {
  const gpu = fakeGpu();
  let engine: NullEngine;
  let scene: Scene;

  beforeEach(() => {
    engine = new NullEngine({
      renderWidth: 640,
      renderHeight: 360,
      textureSize: 512,
      deterministicLockstep: false,
      lockstepMaxSteps: 1,
    });
    Object.assign(engine, gpu.engine);
    scene = new Scene(engine);
    const camera = new FreeCamera('c', new Vector3(0, 2, 0), scene);
    camera.setTarget(new Vector3(0, 2, 10));
    vi.spyOn(RenderTargetWrapper.prototype, 'createDepthStencilTexture').mockReturnValue({
      _hardwareTexture: { getMSAATexture: () => gpu.texture(640, 360, 4) },
    } as unknown as InternalTexture);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    scene.dispose();
    engine.dispose();
  });

  function kit(): NatureKit {
    const tree = MeshBuilder.CreateBox('arvore', { size: TREE_HEIGHT_M }, scene);
    tree.isVisible = false;
    return Object.fromEntries(
      SCENERY_KINDS.map((kind) => [kind, NATURE_KIT_CATALOG[kind].map(() => tree)]),
    ) as unknown as NatureKit;
  }

  it('desenha só depois dos modelos, e só as malhas que têm o que mostrar', () => {
    const scenery = new GpuSceneryView({
      scene,
      engine: engine as unknown as WebGPUEngine,
      cast: vi.fn(),
      removeShadow: vi.fn(),
    });
    const world = new GpuWorldView(scene, engine as unknown as WebGPUEngine, [scenery]);
    scene.render();
    expect(gpu.dispatches).toHaveLength(0);
    scenery.useNature(kit());
    const model = scenery.catalog?.modelOf('tree', 0) ?? -1;
    scenery.pages.put('a', [{ x: 0, y: 0, z: 30, scale: 1, yawRad: 0, model }]);
    world.setFocus(0, 0);
    gpu.dispatches.length = 0;
    scene.render();
    expect(gpu.dispatches.slice(-3)).toEqual([
      [1, 1, 1],
      [1, 1, 1],
      [1, 1, 1],
    ]);
    const drawn = scene.meshes.filter((mesh) => mesh.name.includes('gpu-tela') && mesh.isVisible);
    expect(drawn.length).toBeGreaterThan(0);
    expect(scenery.totals.triangles).toBe(0);
    world.dispose();
    expect(scene.meshes.some((mesh) => mesh.name.includes('gpu-tela'))).toBe(false);
  });
});
