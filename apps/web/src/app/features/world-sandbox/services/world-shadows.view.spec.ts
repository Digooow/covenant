import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { RenderTargetTexture } from '@babylonjs/core/Materials/Textures/renderTargetTexture';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { Scene } from '@babylonjs/core/scene';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  FAST_FLIGHT_SHADOW_REFRESH_FRAMES,
  FAST_FLIGHT_SHADOW_SPEED_MPS,
  SHADOW_HIGH_ALTITUDE_SKIP_M,
  WORLD_SHADOW_RULES,
  createWorldShadows,
} from './world-shadows.view';

describe('createWorldShadows', () => {
  const disposables: (() => void)[] = [];

  afterEach(() => {
    while (disposables.length > 0) disposables.pop()?.();
  });

  function setup(tier: 'lite' | 'balanced' | 'ultra') {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const [dx, dy, dz] = [0.55, -1, 0.45];
    const sun = new DirectionalLight('sun', new Vector3(dx, dy, dz), scene);
    const shadows = createWorldShadows(sun, tier);
    disposables.push(() => {
      shadows.dispose();
      scene.dispose();
      engine.dispose();
    });
    return { scene, sun, shadows };
  }

  it('renders shadows on demand instead of every alternate frame when idle', () => {
    const { sun, shadows } = setup('ultra');
    const shadowMap = sun.getShadowGenerator()?.getShadowMap();
    expect(shadowMap?.refreshRate).toBe(RenderTargetTexture.REFRESHRATE_RENDER_ONCE);
    if (!shadowMap) throw new Error('Shadow map missing');

    const resetSpy = vi.spyOn(shadowMap, 'resetRefreshCounter');
    shadows.follow(0, 0, 0);
    expect(resetSpy).toHaveBeenCalledTimes(1);

    for (let frame = 0; frame < 10; frame += 1) {
      shadows.follow(0, 0, 0);
    }
    expect(resetSpy).toHaveBeenCalledTimes(1);

    shadows.follow(0.3, 0, 0);
    expect(resetSpy).toHaveBeenCalledTimes(2);
    for (let frame = 1; frame < WORLD_SHADOW_RULES.REFRESH_RATE.ultra; frame += 1) {
      shadows.follow(0.3 + frame * 0.25, 0, 0);
      expect(resetSpy).toHaveBeenCalledTimes(2);
    }
    shadows.follow(2, 0, 0);
    expect(resetSpy).toHaveBeenCalledTimes(3);
  });

  it('invalidates the shadow map when casters are added or removed', () => {
    const { scene, sun, shadows } = setup('balanced');
    const shadowMap = sun.getShadowGenerator()?.getShadowMap();
    if (!shadowMap) throw new Error('Shadow map missing');
    const resetSpy = vi.spyOn(shadowMap, 'resetRefreshCounter');
    const mesh = new Mesh('tree-batch', scene);

    shadows.cast(mesh);
    expect(resetSpy).toHaveBeenCalledTimes(1);

    shadows.remove(mesh);
    expect(resetSpy).toHaveBeenCalledTimes(2);
  });

  it('disables shadow generation on lite tier', () => {
    const { sun } = setup('lite');
    expect(sun.getShadowGenerator()).toBeNull();
  });

  it('pauses shadow map refreshes above high altitude and refreshes immediately on descent', () => {
    const { sun, shadows } = setup('ultra');
    const shadowMap = sun.getShadowGenerator()?.getShadowMap();
    if (!shadowMap) throw new Error('Shadow map missing');
    const resetSpy = vi.spyOn(shadowMap, 'resetRefreshCounter');

    shadows.follow(0, 0, 0, 2);
    expect(resetSpy).toHaveBeenCalledTimes(1);

    shadows.follow(10, 120, 10, SHADOW_HIGH_ALTITUDE_SKIP_M + 5);
    shadows.follow(20, 150, 20, SHADOW_HIGH_ALTITUDE_SKIP_M + 20);
    shadows.refresh();
    expect(resetSpy).toHaveBeenCalledTimes(1);

    shadows.follow(20, 10, 20, 10);
    expect(resetSpy).toHaveBeenCalledTimes(2);
  });

  it('throttles low-altitude shadow refreshes during fast flight while keeping walk speed immediate', () => {
    const { sun, shadows } = setup('ultra');
    const shadowMap = sun.getShadowGenerator()?.getShadowMap();
    if (!shadowMap) throw new Error('Shadow map missing');
    const resetSpy = vi.spyOn(shadowMap, 'resetRefreshCounter');

    shadows.follow(0, 10, 0, 10, FAST_FLIGHT_SHADOW_SPEED_MPS + 38);
    expect(resetSpy).toHaveBeenCalledTimes(1);

    for (let i = 1; i < FAST_FLIGHT_SHADOW_REFRESH_FRAMES; i += 1) {
      shadows.follow(i * 10, 10, 0, 10, FAST_FLIGHT_SHADOW_SPEED_MPS + 38);
      expect(resetSpy).toHaveBeenCalledTimes(1);
    }
    shadows.follow(50, 10, 0, 10, FAST_FLIGHT_SHADOW_SPEED_MPS + 38);
    expect(resetSpy).toHaveBeenCalledTimes(2);

    // Caminhada normal: snap novo continua atualizando imediatamente.
    shadows.follow(70, 10, 0, 10, 6);
    expect(resetSpy).toHaveBeenCalledTimes(3);
  });
});
