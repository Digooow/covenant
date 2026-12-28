import type { StorageBuffer } from '@babylonjs/core/Buffers/storageBuffer';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { Scene } from '@babylonjs/core/scene';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GpuSceneDraws, sceneryDrawSlots } from './gpu-scene-draws.view';
import type { GpuSlot } from './gpu-scene-catalog';

const CAMERA_PASS = 7;

describe('GpuSceneDraws', () => {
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

  function setup() {
    const template = MeshBuilder.CreateBox('arvore', {}, scene);
    const slots: GpuSlot[] = [
      { template, shadowOnly: false, band: 0 },
      { template, shadowOnly: true, band: 0 },
    ];
    const buffer = { getBuffer: () => ({ references: 1 }) } as unknown as StorageBuffer;
    const host = { scene, cast: vi.fn(), removeShadow: vi.fn() };
    const draws = new GpuSceneDraws(host, sceneryDrawSlots(slots), buffer, buffer);
    const mesh = (name: string) => {
      const found = scene.meshes.find((candidate) => candidate.name.includes(`gpu-${name}`));
      if (!found) throw new Error(`sem malha ${name}`);
      return found;
    };
    return { draws, host, screen: mesh('tela'), shade: mesh('sombra') };
  }

  it('uma malha por versão, com o lugar das cópias vindo da placa', () => {
    const { screen, shade, host } = setup();
    for (const row of [0, 1, 2, 3]) {
      expect(screen.getVertexBuffer(`world${row}`)).toMatchObject({
        byteStride: 64,
        byteOffset: row * 16,
      });
    }
    expect(screen.isVisible).toBe(false);
    expect(host.cast).toHaveBeenCalledExactlyOnceWith(shade);
    expect(shade.layerMask).toBe(0);
  });

  it('liga os números de desenho na câmera e no mapa de sombras, uma vez', () => {
    const sun = new DirectionalLight('sol', new Vector3(0, -1, 0), scene);
    const map = new ShadowGenerator(64, sun).getShadowMap();
    const { draws, screen, shade } = setup();
    const onScreen = vi.spyOn(screen.subMeshes[0]!, 'setIndirectDrawBuffer');
    const onShade = vi.spyOn(shade.subMeshes[0]!, 'setIndirectDrawBuffer');
    draws.bindPasses(CAMERA_PASS);
    draws.bindPasses(CAMERA_PASS);
    expect(onScreen.mock.calls.map(([, at, pass]) => [at, pass])).toEqual([[0, CAMERA_PASS]]);
    expect(onShade.mock.calls.map(([, at, pass]) => [at, pass])).toEqual(
      map?.renderPassIds.map((pass) => [20, pass]),
    );
  });

  it('mostra só as malhas pedidas e solta tudo no fim', () => {
    const { draws, screen, shade, host } = setup();
    draws.show(Uint8Array.from([1, 0]));
    expect([screen.isVisible, shade.isVisible]).toEqual([true, false]);
    draws.dispose();
    expect(host.removeShadow).toHaveBeenCalledWith(shade);
    expect(screen.isDisposed()).toBe(true);
  });
});
